"""Regression checks for Buffer's concrete GraphQL error variants."""
import io
import json
import unittest

from buffer_publish import BufferError, make_payload, send_to_buffer


class BufferErrorVariantTests(unittest.TestCase):
    def test_instagram_type_is_required_and_matches_story_or_feed(self):
        target = {"platform": "instagram", "post_format": "story", "media_type": "photo",
                  "action": "now", "caption": "", "channel_id": "channel-1",
                  "media_url": "https://media.example.com/story.png"}
        with self.assertRaisesRegex(ValueError, "post type"):
            make_payload(target)
        target["metadata"] = {"instagram": {"type": "post", "shouldShareToFeed": True}}
        with self.assertRaisesRegex(ValueError, "post type"):
            make_payload(target)
        target["metadata"] = {"instagram": {"type": "story", "shouldShareToFeed": False}}
        payload = make_payload(target)
        self.assertEqual(payload["variables"]["input"]["text"], "")
        self.assertEqual(payload["variables"]["input"]["metadata"]["instagram"]["type"], "story")

    def test_invalid_input_is_a_definitive_rejection(self):
        body = {"data": {"createPost": {"__typename": "InvalidInputError",
                                        "message": "Unsupported Instagram format"}}}
        opener = lambda request, timeout: io.BytesIO(json.dumps(body).encode())
        with self.assertRaises(BufferError) as caught:
            send_to_buffer({}, "private-token", opener=opener)
        self.assertFalse(caught.exception.ambiguous)
        self.assertIn("Unsupported Instagram format", str(caught.exception))

    def test_unexpected_server_error_stays_ambiguous(self):
        body = {"data": {"createPost": {"__typename": "UnexpectedError", "message": "Try again"}}}
        opener = lambda request, timeout: io.BytesIO(json.dumps(body).encode())
        with self.assertRaises(BufferError) as caught:
            send_to_buffer({}, "private-token", opener=opener)
        self.assertTrue(caught.exception.ambiguous)


if __name__ == "__main__":
    unittest.main()

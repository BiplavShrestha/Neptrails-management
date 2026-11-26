"""Fake-token checks for local Buffer credentials and the read-only probe."""

from contextlib import nullcontext
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import buffer_credentials
import campaign


class BufferCredentialTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.secret = self.root / ".env.local"

    def put_secret(self, contents="BUFFER_API_TOKEN=fake-local-token\n", mode=0o600):
        self.secret.write_text(contents, encoding="ascii")
        self.secret.chmod(mode)

    def test_private_local_file_loads_without_exposing_value_in_setup(self):
        self.put_secret()
        token, source = buffer_credentials.load_buffer_token(self.root, environ={})
        self.assertEqual((token, source), ("fake-local-token", "local_file"))
        with patch.object(campaign, "MARKETING_ROOT", self.root):
            with patch.dict(os.environ, {}, clear=True):
                result = campaign.run(campaign.parser().parse_args(["setup"]))
        self.assertTrue(result["buffer_token_set"])
        self.assertEqual(result["buffer_token_source"], "local_file")
        self.assertNotIn(token, json.dumps(result))

    def test_environment_overrides_local_file(self):
        self.put_secret()
        self.assertEqual(
            buffer_credentials.load_buffer_token(
                self.root, environ={"BUFFER_API_TOKEN": "fake-environment-token"}),
            ("fake-environment-token", "environment"),
        )

    def test_insecure_permissions_and_shell_syntax_are_rejected(self):
        self.put_secret(mode=0o644)
        with self.assertRaisesRegex(ValueError, "private"):
            buffer_credentials.load_buffer_token(self.root, environ={})
        self.put_secret("BUFFER_API_TOKEN=$(echo unsafe)\n")
        with self.assertRaisesRegex(ValueError, "unquoted"):
            buffer_credentials.load_buffer_token(self.root, environ={})

    def test_symlink_is_rejected(self):
        target = self.root / "target"
        target.write_text("BUFFER_API_TOKEN=fake-local-token\n", encoding="ascii")
        target.chmod(0o600)
        self.secret.symlink_to(target)
        with self.assertRaises(ValueError):
            buffer_credentials.load_buffer_token(self.root, environ={})

    def test_account_probe_sends_only_read_query_and_returns_only_status(self):
        requests = []

        def opener(request, timeout):
            requests.append((request, timeout))
            return io.BytesIO(b'{"data":{"account":{"id":"private-account-id"}}}')

        result = buffer_credentials.verify_buffer_account("fake-local-token", opener=opener)
        self.assertEqual(result, {"authenticated": True})
        request, timeout = requests[0]
        self.assertEqual(request.full_url, "https://api.buffer.com")
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(timeout, 15)
        self.assertEqual(json.loads(request.data), {"query": "query { account { id } }"})
        self.assertEqual(request.get_header("Authorization"), "Bearer fake-local-token")
        self.assertNotIn("private-account-id", json.dumps(result))
        self.assertNotIn("fake-local-token", json.dumps(result))

    def test_graphql_auth_error_is_sanitized(self):
        body = b'{"errors":[{"message":"fake-local-token rejected","extensions":{"code":"UNAUTHORIZED"}}]}'
        result = buffer_credentials.verify_buffer_account(
            "fake-local-token", opener=lambda *args, **kwargs: io.BytesIO(body))
        self.assertEqual(result, {"authenticated": False, "reason": "authorization_failed"})
        self.assertNotIn("fake-local-token", json.dumps(result))

    def test_verify_cli_loads_private_file_and_returns_no_account_data(self):
        self.put_secret()
        with patch.object(campaign, "MARKETING_ROOT", self.root):
            with patch.dict(os.environ, {}, clear=True):
                with patch.object(campaign.buffer_credentials, "verify_buffer_account",
                                  return_value={"authenticated": True}) as verify:
                    result = campaign.run(campaign.parser().parse_args(["verify-buffer"]))
        self.assertEqual(result, {"authenticated": True})
        verify.assert_called_once_with("fake-local-token")

    def test_verify_cli_without_credential_does_not_connect(self):
        with patch.object(campaign, "MARKETING_ROOT", self.root):
            with patch.dict(os.environ, {}, clear=True):
                with patch.object(campaign.buffer_credentials, "verify_buffer_account") as verify:
                    result = campaign.run(campaign.parser().parse_args(["verify-buffer"]))
        self.assertEqual(result, {"authenticated": False, "reason": "credential_missing"})
        verify.assert_not_called()

    def test_publish_execute_uses_local_token_without_network_in_test(self):
        self.put_secret()
        with patch.object(campaign, "MARKETING_ROOT", self.root):
            with patch.dict(os.environ, {}, clear=True):
                with patch.object(campaign.Campaign, "open", return_value=nullcontext(object())):
                    with patch.object(campaign.releases, "publish", return_value={"targets": []}) as publish:
                        result = campaign.run(campaign.parser().parse_args(
                            ["publish", "example", "release-id", "--execute"]))
        self.assertEqual(result, {"targets": []})
        self.assertEqual(publish.call_args.kwargs["token"], "fake-local-token")


if __name__ == "__main__":
    unittest.main()

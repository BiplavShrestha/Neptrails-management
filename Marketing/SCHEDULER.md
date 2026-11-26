# NepTrails scheduler

## Assignment

- **Owner:** Marketing, coordinated by the Director.
- **Requested by:** User, November 25, 2026.
- **Objective:** Hold approved photo and video placements before Buffer and submit them automatically near publish time.
- **Scope:** Marketing campaign commands, approved release queue, Buffer capacity reads, and a local macOS worker.
- **Inputs:** Existing campaign approvals, immutable hosted media, and the configured Buffer account.
- **Done when:** A future approved release can be queued, inspected, and submitted by the worker. Full channels defer their placements, and retries preserve receipts.
- **Rollout:** Accept publishing times from November 27, 2026, Nepal time. Queue new releases when approved. Existing Buffer placements remain on their own schedule.

## Approve and queue a post

Prepare the release with `action` set to `schedule`, the caption and destination finalized, an exact hosted photo or video URL, and the planned publish time. Preview the release and show the exact digest to the approver. Approval through this command also opts the release into the scheduler's time shift policy.

```sh
python3 -B Marketing/pipeline/campaign.py publish CAMPAIGN RELEASE_ID
python3 -B Marketing/pipeline/campaign.py approve CAMPAIGN RELEASE_ID --by 'Human approver' --digest RELEASE_DIGEST --queue
python3 -B Marketing/pipeline/campaign.py schedule status
```

Use `schedule enqueue CAMPAIGN RELEASE_ID` to queue an existing eligible approval. `schedule cancel QUEUE_ID` cancels a placement in the local queue before submission. To change a caption, asset, or destination, cancel the pending placement and approve its replacement.

The worker checks each channel about 15 minutes before its planned publish time. A Feed post and a Story each consume a slot, and Buffer's Free plan allows 10 scheduled placements per channel at once. If the channel fills up, the scheduler checks again and records a later effective time if necessary. The original planned time remains visible. [Buffer placement limits](https://support.buffer.com/articles/how-many-posts-can-i-schedule-in-advance-Kmy2IEecqm)

An accepted placement has a Buffer post ID. Check actual publication in Buffer. An interrupted submission with an unknown result requires reconciliation through the existing `delivery` command before retry. See [Marketing's release workflow](README.md#approve-and-submit-through-buffer).

## Run automatically

Configure the scheduler with the organization ID for the existing Buffer account. The worker reads the key from the existing private `Marketing/.env.local` file. The local queue, settings and worker error log are under `Marketing/campaigns/.scheduler/`.

```sh
python3 -B Marketing/pipeline/campaign.py schedule configure --enabled --allow-time-shift --organization-id BUFFER_ORGANIZATION_ID
python3 -B Marketing/pipeline/scheduler_service.py install
python3 -B Marketing/pipeline/scheduler_service.py status
```

The macOS worker runs every 30 seconds while the user is logged in and the Mac is awake. Buffer handles publication of posts it has already accepted. Use `schedule tick` to inspect the local queue without writing to Buffer. To stop future handoffs, run `python3 -B Marketing/pipeline/scheduler_service.py uninstall`. Local queue records are retained.

If macOS blocks the LaunchAgent from opening a project in Documents, use a shell with access to the project and run `python3 -B Marketing/pipeline/scheduler_service.py run`. This worker checks every 30 seconds while its process is active. Start it again after the Mac restarts. Check `schedule status` for the last completed check. [macOS file access](https://support.apple.com/guide/security/controlling-app-access-to-files-secddd1d86a6/web)

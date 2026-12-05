# Manual test: Away state with a real watch

Covers the fix for stale Away: with the watch out of reach, Claude Code turns end at once; with it in reach and Away on, prompts still go to the watch.

Before you start: the relay is deployed with this version (`npm run deploy`), the plugin is reinstalled, and `holdpoint status` shows the relay as `ok`.

## 1. Watch in reach, Away on: prompts route to the watch

1. Watch connected to the phone (Bluetooth on, Garmin Connect running). Open Holdpoint on the watch and turn Away on.
2. `holdpoint status` shows `device: away, last seen 0 min ago`.
3. In Claude Code, ask for something that needs a permission prompt (for example a `Bash` command that isn't allowed yet).
4. Expected: the prompt shows on the watch, not in the terminal. Approve it, and the command runs.
5. Let the turn finish. Expected: a "finished" card shows on the watch, and Claude Code is ready for the next message straight away (no spinner, no waiting). **Got it** clears the card.

## 2. Watch out of reach: turns end at once

1. Keep Away on, then turn Bluetooth off on the phone (or put the watch in airplane mode). Close the Holdpoint app on the watch.
2. Wait 13 minutes (the relay's 12-minute window, plus a margin).
3. `holdpoint status` shows `Away is on but the device is out of reach (last seen 13 min ago), so prompts stay here`.
4. In Claude Code, send a message. Expected: permission prompts appear in the terminal as normal, and the turn ends as soon as Claude is done. No card reaches the watch.

## 3. Back in reach

1. Turn Bluetooth back on. Open Holdpoint on the watch (or wait up to 5 minutes for its background check).
2. `holdpoint status` shows `device: away, last seen 0 min ago`.
3. Repeat step 1.3. Expected: the prompt goes to the watch again.

## 4. Replies on (optional)

1. `holdpoint replies on`.
2. With the watch in reach and Away on, let a turn finish. Expected: the card offers reply buttons, and Claude Code waits. Tap **Continue**: Claude carries on with it.
3. Type in the terminal while a card is waiting. Expected: the card clears and your message runs.
4. `holdpoint replies off` to go back to notices.

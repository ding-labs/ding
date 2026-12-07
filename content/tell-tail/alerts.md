# Create alerts

Get one notification when a log crosses an error threshold and one when it recovers. Alerts use the percentage of error and fatal lines in a log. AI tool failures are tracked separately.

## Try the threshold locally

```sh
tell-tail --demo --window 5 --output web --open
```

Watch **Error + fatal ratio** for a full 40-second cycle. No webhook is configured yet, so this run sends nothing.

![Five-second rolling window showing almost half of the entries at error or fatal level](screens/rolling.png "A 25% rule would fire here. The window has more than 100 records and nearly half are errors.")

![Traffic resumes with zero errors in the rolling window](screens/healthy.png "Enough new lines arrived below the threshold for a recovery. The quiet period alone could not trigger one.")

## Send an alert

Choose a webhook you control and set `ALERT_WEBHOOK_URL` in your shell. This step sends aggregate counts, your message, the source name and a session ID to that destination. Keep the URL private. Raw log previews stay local.

```sh
tell-tail app.log --window 60 \
  --alert-error-percent 25 \
  --alert-min-records 100 \
  --alert-cooldown 300 \
  --alert-webhook "$ALERT_WEBHOOK_URL"
```

For **Slack** or **Discord**, add `--slack` or `--discord` and use that channel’s incoming webhook. A generic HTTP receiver should accept a JSON POST and return a 2xx response.

## Know when to expect a message

- **Breach** happens at 25% or higher once the last minute contains at least 100 records.
- **Recovery** requires at least 100 records in the window and an error ratio below 25%. It can arrive during cooldown.
- **Cooldown** allows another breach after 300 seconds. A sustained breach sends no reminders.

Delivery is best effort. To test with sample data, replace `app.log --window 60` with `--demo --window 5` and use a test destination.

[Webhook payloads and limits →](usage.md#webhook-alerts) [Check the underlying errors →](metrics.md)
{ .next }

# Quickstart: Email Summary Example

## Prerequisites

- Docker and Docker Compose installed
- An Anthropic API key

## Running the Example

```bash
# From the repository root
cd examples/email-summary

# Set your API key
export ANTHROPIC_API_KEY=sk-ant-...

# Start all services
docker compose up
```

## Expected Output

Within ~30 seconds of starting, you should see output like:

```
rabbitmq    | Server startup complete
producer    | [producer] Connected to RabbitMQ
producer    | [producer] Sent email-1: "Q3 Budget Review Meeting"
consumer    | [consumer] Connected to RabbitMQ
consumer    | [consumer] Waiting for messages...
consumer    | [print_summary] From: alice@example.com | Subject: Q3 Budget Review Meeting
consumer    | Summary: Alice is requesting a meeting with the finance team next Tuesday at 2 PM
consumer    | to review the Q3 budget allocations, specifically focusing on the marketing
consumer    | department's overspend and engineering's hiring pipeline costs.
producer    | [producer] Sent email-2: "Project Atlas Status Update"
consumer    | [print_summary] From: bob@example.com | Subject: Project Atlas Status Update
consumer    | Summary: Bob reports that Project Atlas is on track for the March deadline, with
consumer    | the API integration complete and frontend work 80% done, though the team needs
consumer    | an additional QA resource for the final testing sprint.
```

## Stopping

```bash
docker compose down
```

## Inspecting the Queue

RabbitMQ Management UI is available at http://localhost:15672 (guest / guest). You can see:
- The `email-tasks` queue with message counts
- Dead-lettered messages (if any) in the DLX

## Sending a Custom Message

You can publish a custom email to the queue via the RabbitMQ Management UI or using the `rabbitmqadmin` CLI:

```bash
docker compose exec rabbitmq rabbitmqadmin publish \
  exchange=amq.default \
  routing_key=email-tasks \
  payload='{"taskId":"custom-1","prompt":"Summarize this email:\n\nFrom: you@example.com\nTo: team@example.com\nSubject: Friday Plans\n\nHey team, who wants to grab lunch on Friday?","correlationMetadata":{}}'
```

## Sending a Malformed Message (Error Handling Demo)

```bash
docker compose exec rabbitmq rabbitmqadmin publish \
  exchange=amq.default \
  routing_key=email-tasks \
  payload='this is not valid json'
```

The consumer will log an error and dead-letter the message without crashing.

# Email Summary Example

End-to-end demo of the `agent-queue-consumer` package. A producer publishes sample emails to RabbitMQ, and a consumer uses an LLM agent to summarize each email and print the result.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose
- An [Anthropic API key](https://console.anthropic.com/)
- `npm install` run at the repository root

## Setup

```bash
# From the repository root
cd examples/email-summary

# Create your .env file
cp .env.example .env

# Edit .env and add your Anthropic API key
```

## Run

```bash
docker compose up
```

This starts three services:

| Service | Description |
|---------|-------------|
| **rabbitmq** | RabbitMQ message broker with management UI |
| **producer** | Publishes a sample email every 10 seconds |
| **consumer** | Summarizes each email via Claude and prints the result |

## Expected Output

Within ~30 seconds you should see:

```
rabbitmq-1  | Server startup complete
producer-1  | [producer] Connected to RabbitMQ
producer-1  | [producer] Sent email-1: "Q3 Budget Review Meeting"
consumer-1  | [consumer] Connected to RabbitMQ
consumer-1  | [consumer] Waiting for messages...
consumer-1  |
consumer-1  | [print_summary] Alice is requesting a meeting next Tuesday at 2 PM to review
consumer-1  | Q3 budget allocations, focusing on marketing's 15% overspend and higher-than-
consumer-1  | projected engineering hiring costs. Department leads should bring summaries and
consumer-1  | reallocation proposals, with the CFO joining for the final 15 minutes.
consumer-1  |
producer-1  | [producer] Sent email-2: "Project Atlas - Weekly Status Update"
```

The producer cycles through 6 different sample emails covering meetings, project updates, support alerts, newsletters, thank-you notes, and contract reviews.

## Inspect the Queue

RabbitMQ Management UI: http://localhost:15672

- **Username**: `guest`
- **Password**: `guest`

You can see the `email-tasks` queue, message rates, and any dead-lettered messages.

## Send a Custom Message

```bash
docker compose exec rabbitmq rabbitmqadmin publish \
  exchange=amq.default \
  routing_key=email-tasks \
  payload='{"taskId":"custom-1","prompt":"Summarize the following email:\n\nFrom: you@example.com\nTo: team@example.com\nSubject: Friday Plans\n\nHey team, who wants to grab lunch on Friday? Thinking about trying that new ramen place downtown.","correlationMetadata":{}}'
```

## Test Error Handling

Send a malformed message to see dead-lettering in action:

```bash
docker compose exec rabbitmq rabbitmqadmin publish \
  exchange=amq.default \
  routing_key=email-tasks \
  payload='this is not valid json'
```

The consumer will log a parse error and dead-letter the message without crashing. The next valid email will be processed normally.

## Stop

```bash
docker compose down
```

## Architecture

```
┌──────────┐     ┌───────────┐     ┌──────────┐
│ Producer │────>│ RabbitMQ  │────>│ Consumer │───> STDOUT
│          │     │           │     │ (Agent)  │    (summaries)
└──────────┘     └───────────┘     └──────────┘
  Publishes        email-tasks       Summarizes
  sample emails    queue             via Claude
  every 10s                          + print_summary tool
```

export interface SampleEmail {
  from: string;
  to: string;
  subject: string;
  body: string;
}

export const sampleEmails: SampleEmail[] = [
  {
    from: 'alice.chen@example.com',
    to: 'finance-team@example.com',
    subject: 'Q3 Budget Review Meeting',
    body: `Hi team,

I'd like to schedule a meeting for next Tuesday at 2 PM to review the Q3 budget allocations. We need to discuss the marketing department's overspend by 15% and how it impacts our remaining quarterly targets. Engineering's hiring pipeline costs also came in higher than projected due to the three senior roles we filled in August. Please bring your department summaries and any reallocation proposals. The CFO will join for the last 15 minutes to hear our recommendations.

Thanks,
Alice`,
  },
  {
    from: 'bob.martinez@example.com',
    to: 'project-atlas@example.com',
    subject: 'Project Atlas - Weekly Status Update',
    body: `Team,

Here's the weekly status for Project Atlas. The API integration with the payment provider is now complete and passed all 47 integration tests. Frontend work is at 80% — the dashboard components are done but the settings page still needs the notification preferences panel. We're on track for the March 15th deadline. One blocker: we need an additional QA resource for the final two-week testing sprint starting March 1st. I've already flagged this with HR. The client demo is confirmed for March 20th.

Best,
Bob`,
  },
  {
    from: 'support@cloudhost.example.com',
    to: 'ops-team@example.com',
    subject: 'URGENT: Database Connection Pool Exhaustion on prod-db-03',
    body: `Alert: Production database server prod-db-03 is experiencing connection pool exhaustion. Current active connections: 487/500. This started at 14:32 UTC following the deployment of service v2.8.1. The connection leak appears to be in the user-session-service which is not properly releasing connections after timeout. Immediate action required: either roll back the deployment or apply the hotfix patch in PR #4521. Average response time has degraded from 45ms to 2.3 seconds. Three customer-facing endpoints are affected: /api/users, /api/sessions, and /api/preferences.

— CloudHost Monitoring`,
  },
  {
    from: 'newsletter@techdigest.example.com',
    to: 'subscriber@example.com',
    subject: 'Tech Digest Weekly: AI Agents, Rust 2.0, and Remote Work Trends',
    body: `This week in tech:

1. AI Agent Frameworks are booming — three new open-source projects launched this week for building autonomous AI agents, with a focus on tool-use and multi-step reasoning. Enterprise adoption is accelerating.

2. Rust 2.0 RFC published — the Rust team has opened the RFC for version 2.0, proposing simplified lifetime syntax and async improvements. Community response has been overwhelmingly positive.

3. Remote work stabilizes — new data from a survey of 10,000 companies shows remote work has settled at 3.2 days per week on average, up from 2.8 days last year. Hybrid remains the dominant model.

4. Supply chain security — the OpenSSF announced a new package signing standard that npm, PyPI, and crates.io have all committed to adopting by Q4.

Read more at techdigest.example.com`,
  },
  {
    from: 'dana.wilson@example.com',
    to: 'engineering-leads@example.com',
    subject: 'Thank You - Successful Product Launch',
    body: `Hi everyone,

I wanted to take a moment to thank the entire engineering team for the incredible work on last week's product launch. We shipped on time, with zero critical bugs in the first 48 hours — a first for a major release. The new onboarding flow has already increased activation rates by 23% compared to the previous version. Special shoutout to the platform team for the zero-downtime deployment and the QA team for the comprehensive test coverage. Let's keep this momentum going into Q2. Celebratory lunch on Friday — my treat!

Cheers,
Dana`,
  },
  {
    from: 'carlos.rivera@example.com',
    to: 'legal-team@example.com',
    subject: 'Contract Review Request - Vendor Agreement with DataFlow Inc.',
    body: `Hi Legal,

Please review the attached vendor agreement with DataFlow Inc. for our new data pipeline service. Key terms to focus on: the SLA guarantees 99.95% uptime with financial penalties below that threshold, the data processing addendum references GDPR and SOC2 compliance, and there's a 24-month commitment with a 90-day termination notice clause. Our budget for this is $8,500/month. I need feedback by end of week so we can finalize before their pricing expires on March 1st. The technical evaluation is already complete and approved.

Thanks,
Carlos`,
  },
];

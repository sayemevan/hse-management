import type { ReportRunDto } from '@hse/shared';

import { Logger } from '../../src/core/logging/logger';
import { createDatabase } from '../../src/database/client';
import { processReportJob, type ReportConsumerDeps } from '../../src/modules/report';
import type { JobOutcome } from '../../src/platform/jobs';
import { PDF } from './files';
import { must, type Person } from './team';
import type { IntegrationEnv } from './test-env';

/** Builds requested reports with a renderer that keeps the page instead of printing it. */
export function reportHelpers(harness: () => IntegrationEnv) {
  const pages: string[] = [];

  async function build(
    runId: string,
    overrides: Partial<ReportConsumerDeps> = {},
  ): Promise<JobOutcome> {
    const { env } = harness();
    return processReportJob(
      {
        db: createDatabase(env.DB),
        bucket: env.FILES,
        images: undefined,
        renderer: {
          render: (html) => {
            pages.push(html);
            return Promise.resolve(new Uint8Array(PDF('report')));
          },
        },
        // The expected failures would fill the test output.
        logger: Object.assign(new Logger('error'), { error: () => undefined }),
        clock: Date.now,
        ...overrides,
      },
      { type: 'report.generate', runId },
    );
  }

  const ask = (who: Person, body: Record<string, unknown>) =>
    who.client.call<ReportRunDto>('POST', '/report-runs', {
      body: { format: 'pdf', language: 'en', ...body },
    });

  const run = async (who: Person, id: string) =>
    must(await who.client.call<ReportRunDto>('GET', `/report-runs/${id}`));

  /** Asks for a record's PDF, builds it and returns the page it was made from. */
  async function recordPage(
    who: Person,
    reportKey: string,
    recordId: string,
    language: 'en' | 'ar' = 'en',
  ): Promise<{ run: ReportRunDto; html: string }> {
    const asked = must(await ask(who, { reportKey, recordId, language }), 202);
    await build(asked.id);
    return { run: await run(who, asked.id), html: pages.at(-1) ?? '' };
  }

  return { pages, build, ask, run, recordPage };
}

/** The words of a page, without its styles, fonts and marks. */
export function wordsOf(html: string): string {
  return html
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    // Marks that only steer the direction.
    .replace(/[\u200e\u200f\u2066-\u2069]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');
}

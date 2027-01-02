import { msg, part, plural } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";

export function archiveSettledQuestion(count: number, older: number, m: MessageResolver): string {
  const question = m(
    msg`${plural(
      { count },
      {
        one: "Archive the settled thread?\nIt stays available in Settings > Archive.",
        other: part`Archive ${{ count }} settled threads?\nThey stay available in Settings > Archive.`,
      },
    )}`,
  );
  if (older === 0) return question;
  const left = m(
    msg`${plural(
      { older },
      {
        one: part`${{ older }} older thread is not loaded yet and stays settled.`,
        other: part`${{ older }} older threads are not loaded yet and stay settled.`,
      },
    )}`,
  );
  return `${question}\n${left}`;
}

export function archiveSettledFailureMessage(count: number, m: MessageResolver): string {
  return m(
    msg`${plural(
      { count },
      {
        one: part`${{ count }} thread could not be archived`,
        other: part`${{ count }} threads could not be archived`,
      },
    )}`,
  );
}

/** Archive threads one at a time, keep going after a failure, and return the failure count. */
export async function archiveThreadsOneByOne<Thread>(
  threads: ReadonlyArray<Thread>,
  archive: (thread: Thread) => Promise<boolean>,
): Promise<number> {
  let failures = 0;
  for (const thread of threads) {
    const succeeded = await archive(thread).catch(() => false);
    if (!succeeded) failures += 1;
  }
  return failures;
}

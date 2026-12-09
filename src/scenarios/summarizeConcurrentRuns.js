export function summarizeConcurrentRuns(runs) {
  const totalRuns = runs.length;

  const failedRuns = runs.filter(
    (run) => !run.passed
  ).length;

  const duplicateRuns = runs.filter((run) => {
    const paymentAssertion = run.assertions.find(
      (assertion) => assertion.name === "paymentCount"
    );

    return (
      paymentAssertion &&
      paymentAssertion.actual > paymentAssertion.expected
    );
  }).length;

  return {
    totalRuns,
    passedRuns: totalRuns - failedRuns,
    failedRuns,
    duplicateRuns,
    failureRatePercent:
      totalRuns === 0 ? 0 : (failedRuns / totalRuns) * 100,
  };
}
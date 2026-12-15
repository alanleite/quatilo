export function alertOperationId(
  alertId: string,
  messageDigest: string,
): string {
  return JSON.stringify(["alert-v1", alertId, messageDigest]);
}

export function launchAlertOperationId(
  launch: string,
  reason: string,
  alertId: string,
  messageDigest: string,
): string {
  return alertOperationId(
    JSON.stringify([launch, reason, alertId]),
    messageDigest,
  );
}

export function sellableBatchWhere(now: Date) {
  const today = new Date(now.getTime());
  today.setUTCHours(0, 0, 0, 0);

  return {
    availableQuantity: { gt: 0 },
    expirationDate: { gte: today },
  };
}

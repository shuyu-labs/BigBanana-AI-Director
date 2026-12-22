export const getSortedUniqueVideoDurations = <T extends number>(durations: readonly T[]): T[] =>
  Array.from(new Set(durations)).sort((left, right) => left - right) as T[];

export const isContinuousVideoDurationRange = (durations: readonly number[]): boolean => {
  const sortedDurations = getSortedUniqueVideoDurations(durations);
  return (
    sortedDurations.length > 1 &&
    sortedDurations.every(
      (duration, index) => index === 0 || duration === sortedDurations[index - 1] + 1
    )
  );
};

export default async function observe(request) {
  if (request.operation === "manifest") return { ...request, data: null };
  const scenario = await Bun.file(process.env.METRICS_SCENARIO_FILE).json();
  const validTime = (time) =>
    typeof time === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(time) &&
    Number.isFinite(Date.parse(time)) &&
    new Date(time).toISOString().slice(0, 19) === time.slice(0, 19);
  if (!validTime(scenario.now)) throw new Error("scenario unavailable");
  const resourceKeys = ["metric", "service", "environment"];
  if (request.operation === "exists") {
    if (
      !Array.isArray(scenario.resources) ||
      !scenario.resources.every(
        (item) =>
          item &&
          Object.keys(item).length === resourceKeys.length &&
          resourceKeys.every(
            (key) => typeof item[key] === "string" && item[key].length > 0,
          ),
      )
    )
      throw new Error("inventory unavailable");
    return {
      ...request,
      data: {
        ...request.data,
        existence: scenario.resources.some((item) =>
          resourceKeys.every((key) => item[key] === request.data[key]),
        )
          ? "present"
          : "absent",
        observedAt: scenario.now,
      },
    };
  }
  if (
    request.operation !== "observe" &&
    request.operation !== "observeEvidence"
  )
    throw new Error("unsupported operation");
  const keys = [
    ...resourceKeys,
    "windowStart",
    "windowEnd",
    "experiment",
    "variant",
  ];
  const found = scenario.observations.filter(
    (item) =>
      item?.observation &&
      typeof item.observation === "object" &&
      ("sampleCount" in item.observation || "anomalies" in item.observation) ===
        (request.operation === "observeEvidence") &&
      keys.every((key) => item.observation[key] === request.data[key]),
  );
  if (
    found.length !== 1 ||
    !validTime(found[0].availableAt) ||
    Date.parse(found[0].availableAt) > Date.parse(scenario.now)
  )
    throw new Error("observation unavailable");
  return { ...request, data: found[0].observation };
}

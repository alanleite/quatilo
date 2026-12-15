export default function plugin(request) {
  if (request.operation === "manifest") return { ...request, data: null };
  return {
    ...request,
    data: {
      ...request.data,
      value: 1,
      source: "example",
      observedAt: "2026-12-12T00:00:00Z",
    },
  };
}

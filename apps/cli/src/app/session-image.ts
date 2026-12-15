// The Runner's pinned session image, downloaded once when it is missing
// (specs/093-cli-doctor), for `install` and `doctor --pull`. The Runner itself
// never pulls an image during a run.
import type { SessionImage } from "../domain/doctor.ts";
import type { Docker } from "../ports.ts";

export async function prepareSessionImage(
  ports: Readonly<{ docker: Docker; report: (line: string) => void }>,
  image: string,
): Promise<SessionImage> {
  const version = await ports.docker.version();
  if (version.kind === "missing") return "docker-missing";
  if (version.kind === "silent") return "docker-silent";
  if (await ports.docker.imagePresent(image)) return "present";
  ports.report(
    `Downloading the Runner's session image ${image}; this can take a few minutes`,
  );
  return (await ports.docker.pull(image)) &&
    (await ports.docker.imagePresent(image))
    ? "pulled"
    : "pull-failed";
}

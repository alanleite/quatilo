import { dockerContract } from "../src/testing/docker.contract.ts";
import { createFakeDocker } from "../src/testing/docker.fake.ts";

dockerContract("fake", async () => {
  const absent = createFakeDocker(["postgres:17.6"]);
  absent.state.installed = false;
  return {
    docker: createFakeDocker(["postgres:17.6"]).docker,
    absent: absent.docker,
    image: "postgres:17.6",
    name: "quatilo-up-test",
    port: 1,
    passwordFile: "/data/postgres-password",
    cleanUp: async () => {},
  };
});

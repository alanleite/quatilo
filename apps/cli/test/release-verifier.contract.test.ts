import { releaseVerifierContract } from "../src/testing/release-verifier.contract";
import { createFakeReleaseVerifier } from "../src/testing/release-verifier.fake";

releaseVerifierContract("fake", () => createFakeReleaseVerifier());

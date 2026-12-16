import { z } from "zod";
import { defineEventType } from "../define";
import {
  branchNamePattern,
  contentHashPattern,
  modelPattern,
  prepareModes,
  previewPorts,
  pullRequestText,
  safeNamePattern,
} from "../runner/step-request";
import { modelChoice, sessionImage, thinking } from "../workspace/models";

const positiveInt = z.number().int().positive();
const safeName = z.string().regex(safeNamePattern);

/**
 * Run one session: an artifact session, or a code session when `code` names
 * the artifact's branch. Owned by Studio and the Orchestrator, taken by the
 * Runner. The payload is the Runner's step request without `runId` and
 * `attempt`: the Runner uses the work item's id and the queue's attempt
 * number. Its JSON Schema states the payload's structural rules; the Runner
 * checks the rest with the full step request schema
 * (specs/005-runner-postgres/research.md R2, R3).
 */
export const sessionRun = defineEventType({
  type: "session.run",
  kind: "work",
  owners: ["studio", "orchestrator"],
  envelope: {
    requires: ["flowRun"],
  },
  versions: [
    {
      version: 1,
      payload: z.strictObject({
        session: z.strictObject({
          instructions: z.string().min(1),
          skill: safeName,
          model: z.string().regex(modelPattern),
          thinking: thinking.optional(),
          fallback: modelChoice.optional(),
          contextLimit: positiveInt,
          timeoutSeconds: positiveInt,
          image: sessionImage.optional(),
          preview: previewPorts.optional(),
        }),
        versions: z.array(
          z.strictObject({
            name: safeName,
            version: positiveInt,
            files: z.array(
              z.strictObject({
                path: z.string().min(1),
                hash: z.string().regex(contentHashPattern),
              }),
            ),
          }),
        ),
        input: z.json(),
        /** A code session: the artifact's branch and how to prepare it (spec 015). */
        code: z
          .strictObject({
            branch: z.string().max(200).regex(branchNamePattern),
            prepare: z.enum(prepareModes).optional(),
            /** The title, links and footer of the pull requests it ensures (spec 110). */
            pullRequest: pullRequestText.optional(),
          })
          .optional(),
        readCode: z
          .strictObject({
            services: z.array(safeName).min(1).optional(),
          })
          .optional(),
      }),
    },
  ],
  converters: {},
});

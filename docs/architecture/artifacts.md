---
pageClass: entries-page artifacts-page
---

# Artifacts

Everything a flow produces besides code: specs, plans, designs and the files that go with them. An artifact is an id that everything about one piece of work hangs from, from an empty start through specs to production: every flow run and execution on it, each step's versions, and people's inputs, comments and reactions, as [Studio](/architecture/studio) describes. Code stays in its Git repository.

## What an artifact holds

**Tags**\
Short labels that say what kind of work the artifact is, such as `hotfix`, which only its flows apply and remove, as [Studio](/architecture/studio#the-parts) describes.

**Text**\
Markdown, HTML and JSON, the bulk of every artifact. Many small files in folders and subfolders.

**Only files**\
A version is files, including `fields.json`, with the complete structure of the step's fields and the values AI wrote, which in a flow's final version carry the change's deterministic rules. A step's fields are not a separate output: the session writes them in that file, and Studio reads them from it, as [Studio](/architecture/studio#what-a-round-sends-and-gets-back) describes.

**Images and designs**\
Mockups, icons and generated images for the product. Larger, binary files.

**Animations**\
Files that describe animations, such as SVG or the output of an animation tool, used by the product.

## Artifact file library

Every artifact has a library of files people attach through Studio and files produced by rounds. A person who can see the artifact can attach, read, download, consider and disregard its files. The library retains every file permanently; disregarding one excludes it from future consideration, not from history. Before an upload, Studio warns that colleagues and AI models receive the file.

Each file is identified by the hash of its content: the same hash is the same file. Each is considered or disregarded. A person can switch an existing file's state; AI cannot. Reattaching content already in the library does not create another file: it considers the existing one.

A round adds to the library only what AI writes for people: the files it writes under `files/` in its output folder, such as a market analysis people should read. A successful round's files there, in the types accepted by the library, enter it considered as well as belonging to their version. Every other file a round writes, such as `fields.json`, the step's form, or `spec.md` and `rollout.json`, which pass context to later sessions, belongs only to its version: it never enters the library or an approval's files. Files under `files/` in other types, such as HTML and SVG, also remain only in their version. If a generated file's hash already belongs to a library file, it remains the same file and its existing considered or disregarded state does not change. A new file with different content does not change the state of an older file, even when their paths match.

The library accepts plain text, Markdown, JSON, PDF, PNG and JPEG, up to 10 MB per file. At most 20 files can be considered at once; all files in the library, including disregarded ones, together occupy at most 100 MB per artifact. A repeated file does not consume space twice. Studio refuses an operation that exceeds a limit.

Each version keeps the hashes of the files considered in the snapshot sent to its round, and the library's history shows who considered or disregarded each file and the version associated with the action. Its own output files are recorded separately. Approval records the hashes considered when people react, as [Studio](/architecture/studio#reactions-and-approvals) describes.

## How it is stored

**A version keeps its files**\
Each version AI writes for a step keeps the step's files as they were at that moment: their paths and their content. A version never changes; the next version may add, change or remove files.

**Approvals point to a version**\
An approval records the version it approves, which fixes every file in it.

**A version remembers what it read**\
A version records the versions it read, such as a plan's version and the spec version it was based on. A finished step never gets another version, so the spec a plan read stays the spec people approved, as [Studio](/architecture/studio#a-step-start-to-finish) describes.

**Content is stored once**\
Inside, each file's content is stored once under a hash of it, so a file that stays the same across versions takes no extra space. People and APIs never see the hash.

**Archiving hides, it does not delete**\
An archived artifact leaves the default list of artifacts and keeps everything it holds: every version, file, approval and its activity. Unarchiving brings it back as it was, as [Studio](/architecture/studio#the-parts) describes.

**Where content lives is replaceable**\
Content lives in PostgreSQL, and large binary files in S3-compatible storage, behind the same port. Content is uploaded before Studio records the version or library attachment; content that no version, library file or execution run uses is cleaned up afterwards. See [Orchestrator](/architecture/orchestrator#an-execution-step-by-step).

## How a session uses versions

```mermaid
flowchart LR
  subgraph Store
    direction TB
    V[Versions and approvals]
    C[Content by hash]
  end
  subgraph Machine[Runner machine]
    direction LR
    subgraph Run[Run folder]
      direction TB
      A[Versions, read-only]
      WS[Workspace, read-only]
      W[Code, writable]
      O[Output]
      A ~~~ WS
      WS ~~~ W
      W ~~~ O
    end
  end
  C -->|the files the work item lists, by hash| A
  O -->|content, then Studio records the version| Store
```

**Read-only copy**\
The Runner gives each session a read-only copy of the versions it needs, next to the read-only [workspace](/product/workspace) and the writable code, in the run's folder. [Runs](/architecture/runs) describes the whole run, and [Runner](/architecture/runner#folder-layout) the exact folders of each session.

**Preparing a session**\
The Runner reads the files its work item lists, by path and hash, and never looks a version up. It downloads the content, checks each hash and writes each file into the run's folder, recreating the folders from the paths. The folder is deleted when the run ends.

**Local cache**\
Each machine keeps content by hash, so preparing a session downloads only what changed.

**New versions**\
What the agent writes goes to a separate output folder. The Runner hashes each file, uploads the content the store does not have straight to the central store, and returns the list of paths and hashes with its result. The agent never edits a version in place.

**Studio records the version**\
The Runner never records a version. Studio records the new version in one transaction, after checking that the result comes from the current attempt. It is the pattern code follows: the Runner moves the content, as it commits and pushes the code, and the owner decides what the result means, as the Orchestrator decides the next step of an execution.

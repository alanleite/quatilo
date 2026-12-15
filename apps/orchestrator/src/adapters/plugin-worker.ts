export async function pluginWorker(entry: string | undefined) {
  if (!entry) throw new Error("missing plugin entry");
  const plugin = await import(entry);
  const request = await Bun.stdin.json();
  const result = await plugin.default(request);
  await new Promise<void>((ready, failed) => {
    process.stdout.write(JSON.stringify(result), (error) => {
      if (error) failed(error);
      else ready();
    });
  });
  process.exit(0);
}

if (import.meta.main) await pluginWorker(process.argv[2]);

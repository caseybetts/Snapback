import { copyFile, mkdir } from "node:fs/promises";

const destination = new URL("../dist/", import.meta.url);
await mkdir(destination, { recursive: true });
await mkdir(new URL("assets/", destination), { recursive: true });
for (const name of ["index.html", "styles.css", "assets/lab-floor.png"]) {
  await copyFile(new URL(`../${name}`, import.meta.url), new URL(name, destination));
}

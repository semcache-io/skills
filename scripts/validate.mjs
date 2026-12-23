import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

const BANNED_PATTERNS = [
  { label: "Envelope v1", regex: /envelope\s*v1/i },
  { label: "UUIDv7", regex: /uuidv7/i },
  { label: "data-plane", regex: /data[-_ ]plane/i },
  { label: "control-plane", regex: /control[-_ ]plane/i },
  { label: "cell_id", regex: /cell[-_]id/i },
  { label: "Jev", regex: /\bjev\b/i },
  { label: "embeddings", regex: /\bembedding(?:s)?\b/i },
  { label: "pgvector", regex: /pgvector/i },
  { label: "ONNX", regex: /\bonnx\b/i },
  { label: "cross-encoder", regex: /cross[-_ ]encoder/i },
  { label: "CAS acronym", regex: /\bCAS\b/ },
  { label: "local-stack", regex: /local[-_ ]stack/i },
  { label: "oonga-studio", regex: /oonga-studio/i },
  { label: "/v1/operator", regex: /\/v1\/operator/i },
  { label: "tiny_dense", regex: /tiny_dense/i },
  { label: "shortlist_k", regex: /shortlist_k/i },
  { label: "none_probability", regex: /none_probability/i },
  { label: "vector database", regex: /vector\s+database/i },
  { label: "semantic judge", regex: /semantic\s+judge/i },
  { label: "Redis glob", regex: /redis\s+glob/i },
  { label: "soft-delete", regex: /soft[-_ ]delete/i },
  { label: "keyset-paginated", regex: /keyset[-_ ]paginated/i },
];

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === ".git" || entry === "node_modules") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key) fields[key] = val;
  }
  return fields;
}

const errors = [];

// 1. Validate Agent Skills specification in skills/<name>/SKILL.md
const skillsDir = join(REPO_ROOT, "skills");
if (!existsSync(skillsDir)) {
  errors.push("Missing skills/ directory");
} else {
  const skillDirs = readdirSync(skillsDir).filter((d) =>
    statSync(join(skillsDir, d)).isDirectory(),
  );
  if (skillDirs.length === 0) {
    errors.push("No skills found under skills/");
  }
  for (const dirName of skillDirs) {
    const skillPath = join(skillsDir, dirName, "SKILL.md");
    if (!existsSync(skillPath)) {
      errors.push(`skills/${dirName}: missing SKILL.md`);
      continue;
    }
    const content = readFileSync(skillPath, "utf-8");
    const fm = parseFrontmatter(content);
    if (!fm) {
      errors.push(`skills/${dirName}/SKILL.md: missing YAML frontmatter`);
      continue;
    }
    if (fm.name !== dirName) {
      errors.push(`skills/${dirName}/SKILL.md: frontmatter name '${fm.name}' must match directory '${dirName}'`);
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fm.name ?? "") || (fm.name ?? "").length > 64) {
      errors.push(`skills/${dirName}/SKILL.md: invalid skill name '${fm.name}'`);
    }
    if (!fm.description || fm.description.length > 1024) {
      errors.push(`skills/${dirName}/SKILL.md: description must be 1..1024 chars`);
    }

    // Verify all local markdown reference links exist
    for (const m of content.matchAll(/\]\((references\/[^)]+)\)/g)) {
      const refTarget = join(skillsDir, dirName, m[1]);
      if (!existsSync(refTarget)) {
        errors.push(`skills/${dirName}/SKILL.md: broken reference link '${m[1]}'`);
      }
    }
  }
}

// 2. Strict IP hygiene scan across all repository files (excluding this validator itself)
const allFiles = walkFiles(REPO_ROOT).filter((p) => !p.endsWith("scripts/validate.mjs"));
if (allFiles.length === 0) {
  errors.push("No files scanned for hygiene");
}
for (const filePath of allFiles) {
  const content = readFileSync(filePath, "utf-8");
  const rel = relative(REPO_ROOT, filePath);
  for (const { label, regex } of BANNED_PATTERNS) {
    if (regex.test(content)) {
      errors.push(`${rel}: matched banned term '${label}'`);
    }
  }
}

if (errors.length > 0) {
  console.error("Validation failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`Validated ${allFiles.length} files across skills and rules with 0 errors.`);

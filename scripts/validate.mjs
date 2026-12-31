import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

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
  }
}

// 1b. Verify all relative markdown links across every .md and .mdc file in the repo (BB-300)
const allFiles = walkFiles(REPO_ROOT).filter((p) => !p.endsWith("scripts/validate.mjs"));
const markdownFiles = allFiles.filter((p) => /\.(?:md|mdc)$/i.test(p));
for (const mdPath of markdownFiles) {
  const relPath = relative(REPO_ROOT, mdPath);
  // Strip fenced code blocks before scanning links so example markdown doesn't trigger false positives.
  const raw = readFileSync(mdPath, "utf-8").replace(/```[\s\S]*?```/g, "");
  for (const m of raw.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = m[1];
    if (
      !target ||
      target.startsWith("#") ||
      /^(?:https?:|mailto:|tel:|data:)/i.test(target)
    ) {
      continue;
    }
    const pathWithoutFragment = target.split("#")[0]?.split("?")[0] ?? "";
    if (!pathWithoutFragment) continue;
    const resolved = pathWithoutFragment.startsWith("/")
      ? join(REPO_ROOT, pathWithoutFragment.slice(1))
      : resolve(dirname(mdPath), pathWithoutFragment);
    if (!existsSync(resolved)) {
      errors.push(`${relPath}: broken relative link '${target}'`);
    }
  }
}

// 2. Verify SEMCACHE_MODE default consistency across integrate skill and references
const integrateSkillPath = join(skillsDir, "semcache-integrate", "SKILL.md");
if (existsSync(integrateSkillPath)) {
  const integrateSkill = readFileSync(integrateSkillPath, "utf-8");
  if (/SEMCACHE_MODE[^\n]*default\s+"active"/i.test(integrateSkill)) {
    errors.push(
      'skills/semcache-integrate/SKILL.md: SEMCACHE_MODE must document default "observe" to match reference snippets',
    );
  }
}

if (allFiles.length === 0) {
  errors.push("No files found in repository");
}

if (errors.length > 0) {
  console.error("Validation failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`Validated ${allFiles.length} files across skills and rules with 0 errors.`);

/**
 * One quoted-heredoc file install. marker must not appear in content;
 * markerError is thrown when it does.
 */
export interface HeredocWrite {
  readonly target: string;
  readonly marker: string;
  readonly content: string;
  readonly mode: string;
  readonly markerError: string;
  readonly leadingLines?: readonly string[];
  readonly createParentDirectory?: boolean;
  readonly trailingLines?: readonly string[];
}

/**
 * Renders `cat > target <<'marker'` (quoted marker prevents shell expansion),
 * strips one trailing newline from content, applies chmod mode, and optionally
 * creates the 0755 parent directory plus leading/trailing commands. Throws
 * markerError if content contains the marker, preventing early termination.
 */
export const writeHeredoc = ({
  target,
  marker,
  content,
  mode,
  markerError,
  leadingLines = [],
  createParentDirectory = false,
  trailingLines = [],
}: HeredocWrite): string => {
  if (content.includes(marker)) {
    throw new Error(markerError);
  }
  const lines: string[] = [...leadingLines];
  if (createParentDirectory) {
    lines.push(`install -d -m 0755 "$(dirname ${target})"`);
  }
  lines.push(
    `cat > ${target} <<'${marker}'`,
    content.endsWith("\n") ? content.slice(0, -1) : content,
    marker,
    `chmod ${mode} ${target}`,
    ...trailingLines,
    "",
  );
  return lines.join("\n");
};

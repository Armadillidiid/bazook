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

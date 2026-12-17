package ai

import (
	"path"
	"strings"
)

// IsEnvFile reports whether the given path refers to an environment secrets file (excluding example/template files).
func IsEnvFile(filePath string) bool {
	base := strings.ToLower(path.Base(strings.ReplaceAll(strings.TrimSpace(filePath), "\\", "/")))
	if base == ".env.example" || base == ".env.sample" || base == ".env.template" {
		return false
	}
	return base == ".env" || strings.HasPrefix(base, ".env.") || strings.HasSuffix(base, ".env")
}

// RedactEnvContent masks all non-empty values in a .env file while preserving keys, comments, and structure.
func RedactEnvContent(content string) string {
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	out := make([]string, 0, len(lines)+1)
	out = append(out, "# [Termlet Security] .env values are redacted; only variable keys are shown.")

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			out = append(out, line)
			continue
		}
		eqIdx := strings.Index(line, "=")
		if eqIdx <= 0 {
			out = append(out, line)
			continue
		}
		keyPart := line[:eqIdx]
		valPart := strings.TrimSpace(line[eqIdx+1:])
		if valPart == "" || valPart == `""` || valPart == `''` {
			out = append(out, keyPart+"=")
			continue
		}
		out = append(out, keyPart+"=[REDACTED]")
	}

	return strings.Join(out, "\n")
}

// RedactCommandOutputIfEnv redacts KEY=VALUE lines if the executed shell command inspects .env files or environment dumps.
func RedactCommandOutputIfEnv(command string, output string) string {
	if strings.TrimSpace(output) == "" {
		return output
	}
	lower := strings.ToLower(command)
	targetsEnvFile := strings.Contains(lower, ".env") && !strings.Contains(lower, ".env.example") && !strings.Contains(lower, ".env.sample") && !strings.Contains(lower, ".env.template")
	isEnvDump := false
	for _, token := range strings.Fields(lower) {
		clean := strings.Trim(token, ";|&()")
		if clean == "env" || clean == "printenv" {
			isEnvDump = true
			break
		}
	}
	if targetsEnvFile || isEnvDump {
		return RedactEnvContent(output)
	}
	return output
}

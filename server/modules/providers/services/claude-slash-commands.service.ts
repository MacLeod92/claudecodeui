import path from 'node:path';

import { appConfigDb } from '@/modules/database/index.js';

/**
 * One slash command a live Claude Code session reported, as the commands
 * list serves it. `name` keeps the leading slash, like file commands do.
 */
type ClaudeSessionSlashCommand = {
  name: string;
  description: string;
  argumentHint: string;
};

type ClaudeSlashCommandsServiceDependencies = {
  readValue: (key: string) => string | null;
  writeValue: (key: string, value: string) => void;
};

// Each project's list is one `app_config` row, so it survives a restart
// without a table of its own.
const STORAGE_KEY_PREFIX = 'claude_sdk_slash_commands:';

const storageKeyFor = (projectPath: string) => `${STORAGE_KEY_PREFIX}${path.resolve(projectPath)}`;

/**
 * Keeps only the commands CloudCLI cannot list another way: the SDK marks
 * Claude Code's own commands `builtin`, and most of those need the terminal.
 * A name with whitespace (an MCP prompt such as "Server:Prompt (MCP)") cannot
 * be typed as a command, because the composer ends the name at the first space.
 */
function normalizeSlashCommands(commands: unknown): ClaudeSessionSlashCommand[] {
  if (!Array.isArray(commands)) {
    return [];
  }
  const seenNames = new Set<string>();
  const normalized: ClaudeSessionSlashCommand[] = [];
  for (const command of commands) {
    if (!command || typeof command !== 'object' || (command as { builtin?: unknown }).builtin === true) {
      continue;
    }
    const { name, description, argumentHint } = command as Record<string, unknown>;
    if (typeof name !== 'string') {
      continue;
    }
    const bareName = name.trim().replace(/^\/+/, '');
    if (!bareName || /\s/.test(bareName) || seenNames.has(bareName)) {
      continue;
    }
    seenNames.add(bareName);
    normalized.push({
      name: `/${bareName}`,
      description: typeof description === 'string' ? description : '',
      argumentHint: typeof argumentHint === 'string' ? argumentHint : '',
    });
  }
  return normalized;
}

/** Builds the service around an injected key-value store (tests pass a Map). */
export function createClaudeSlashCommandsService(dependencies: ClaudeSlashCommandsServiceDependencies) {
  return {
    /**
     * Replaces the stored list for a project with what a session reported
     * (`supportedCommands()` or a `commands_changed` push). The list is the
     * whole truth each time, so a command a mod removed drops out.
     */
    record(projectPath: string, commands: unknown): void {
      if (!projectPath) {
        return;
      }
      try {
        dependencies.writeValue(storageKeyFor(projectPath), JSON.stringify(normalizeSlashCommands(commands)));
      } catch (error) {
        console.warn('[slash-commands] Could not save session commands:', error);
      }
    },

    /** The last list a session in this project reported, or [] when none did. */
    list(projectPath: string): ClaudeSessionSlashCommand[] {
      if (!projectPath) {
        return [];
      }
      const stored = dependencies.readValue(storageKeyFor(projectPath));
      if (!stored) {
        return [];
      }
      try {
        return normalizeSlashCommands(JSON.parse(stored));
      } catch {
        return [];
      }
    },
  };
}

/**
 * Used by the Claude runtime provider to record the slash commands a live
 * session reports, and by the Commands module to add them to the composer's
 * command list. Mods and plugins register these at run time, so no file in
 * `.claude/commands/` describes them.
 */
export const claudeSlashCommandsService = createClaudeSlashCommandsService({
  readValue: (key) => appConfigDb.get(key),
  writeValue: (key, value) => appConfigDb.set(key, value),
});

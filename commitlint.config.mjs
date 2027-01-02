export default {
  extends: ['@commitlint/config-conventional'],
  // The default skips `Revert "..."`, a header semantic-release cannot read, so a revert alone would release nothing.
  defaultIgnores: false,
  // A merge commit, which git names itself, raises no version by design: the commits it brings are checked.
  ignores: [(message) => message.startsWith('Merge ')],
  rules: {
    'type-enum': [2, 'always', ['feat', 'fix', 'perf', 'build', 'chore', 'ci', 'docs', 'style', 'refactor', 'test']],
  },
};

export default {
  defaultIgnores: false,
  parserPreset: {
    parserOpts: {
      headerPattern: /^([a-z][a-z0-9-]*)(?:\(([^\s()]+)\))?: (\S.*)$/,
      headerCorrespondence: ['type', 'scope', 'subject'],
    },
  },
  rules: {
    'type-empty': [2, 'never'],
    'subject-empty': [2, 'never'],
  },
};

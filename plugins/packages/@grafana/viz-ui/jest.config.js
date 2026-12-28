export default {
  transform: { '^.+\\.[tj]s$': '@swc/jest' },
  transformIgnorePatterns: [],
  roots: ['<rootDir>/src'],
};

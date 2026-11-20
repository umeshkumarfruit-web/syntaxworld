// Unit tests: src ke andar ki *.spec.ts files (database ki zaroorat nahi)
module.exports = {
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: { '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: '<rootDir>/../tsconfig.json', diagnostics: { ignoreCodes: [151002] } },
    ] },
  testEnvironment: 'node',
  coverageDirectory: '../coverage',
};

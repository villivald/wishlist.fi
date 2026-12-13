const expo = require("eslint-config-expo/flat");

module.exports = [
  ...expo,
  { ignores: [".expo/**", "dist/**", "ios/**", "android/**", "expo-env.d.ts"] },
];

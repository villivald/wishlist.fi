const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Hoisted native modules must use the same React as the Expo app, including JSX.
config.resolver.resolveRequest = (context, name, platform) => {
  const moduleName =
    name === "react" || name.startsWith("react/")
      ? require.resolve(name)
      : name;
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

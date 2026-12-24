// Metro config: the app imports packages/proto and packages/wm-core as TS
// source (no root workspace), so Metro must watch them and resolve their
// imports from app/node_modules.
const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const packagesRoot = path.resolve(projectRoot, '../packages');
const config = getDefaultConfig(projectRoot);

config.watchFolders = [path.join(packagesRoot, 'proto/src'), path.join(packagesRoot, 'wm-core/src')];
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules')];
// Never crawl the packages' own dev tooling (tsx, esbuild, @types/node).
config.resolver.blockList = [/packages[\\/][^\\/]+[\\/]node_modules[\\/].*/];

const WM_CORE_INDEX = path.join(packagesRoot, 'wm-core/src/index.ts');

const aliases = {
  '@pixelproof/proto': path.join(packagesRoot, 'proto/src/index.ts'),
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@pixelproof/wm-core') {
    return { type: 'sourceFile', filePath: WM_CORE_INDEX };
  }
  if (aliases[moduleName]) {
    return { type: 'sourceFile', filePath: aliases[moduleName] };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

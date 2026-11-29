# Ato self-hosted web client

This tree is the open-source, self-hosted web client of Ato. It contains the
self-hosted distribution only; the hosted commercial application is not part
of it.

The canonical repository is ato-run/pwa (https://github.com/ato-run/pwa).

## Build

The container build installs the locked dependencies and builds the
self-hosted bundle:

    COPY package.json package-lock.json ./
    RUN npm ci
    COPY . .
    RUN npm run build:selfhost   # output: dist-selfhost/

## Check

    npm run typecheck   # tsc --noEmit over the exported sources
    npm test            # vitest run

## Generated files

package.json, tsconfig.json, vitest.config.ts and this README are generated
for the export; OSS_EXPORT.json records the source commit, the exporter
version and a digest of the exported files. With a licence configured, the
tracked licence text is also copied to LICENSE. Every other file is copied
unchanged from the upstream source tree.

## License

MPL-2.0. The full license text is in LICENSE.

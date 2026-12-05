# myStream

myStream is an Osean Studio downstream of [Punktfunk](https://git.unom.io/unom/punktfunk). The [macOS Actions workflow](https://github.com/oseanstudio/myStream/actions/workflows/macos.yml) builds the client for Apple Silicon and Intel using the upstream Xcode project. The test archive contains `Punktfunk.app` with an ad hoc signature. The upstream [README](../README.md) covers setup and pairing.

## Keeping up with Punktfunk

Add the canonical upstream remote if it isn't already configured.

```sh
git remote add upstream https://git.unom.io/unom/punktfunk.git
```

Fetch `upstream/main` and merge it into `main` to preserve both histories. Keep each myStream feature in its own commit. Prefer upstream plugin or extension points. When a feature needs core changes, keep the integration small and in the same commit as the feature.

When upstream ships the equivalent, remove the downstream feature in a separate commit. Revert its original commit if the revert leaves the upstream implementation intact. Build and test after each upstream merge and feature removal.

Punktfunk's [MIT](../LICENSE-MIT) and [Apache 2.0](../LICENSE-APACHE) licenses and [third-party notices](../THIRD-PARTY-NOTICES.txt) are included.

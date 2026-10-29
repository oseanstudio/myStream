# punktfunk-plugin-stats-black-box

A [punktfunk](https://git.unom.io/unom/punktfunk) host plugin that records the host's streaming
stats during every stream, so a session that stuttered can be looked at afterwards without having
to reproduce it. The console lists the recordings under **Performance** → **Recordings**.

## Use

Install **Stats black box** from the console's plugin store. There's nothing to set up.

- A recording starts when a stream starts and is saved when streaming stops.
- A long stream is saved in parts before the host's sample limit, so the end of a session is kept.
- The plugin keeps its newest twenty recordings and deletes its older ones.
- A recording you start or stop yourself on **Performance** is yours: the plugin never deletes it.
  If you stop one of the plugin's recordings mid-stream, it stays off until that stream ends.

Recording costs little: the host adds a sample every second or two, and times three more stages
per frame while a capture runs.

## Develop

```sh
bun install
bun test
bunx tsc --noEmit
bunx biome check
```

Licensed MIT OR Apache-2.0.

## Use of AI

This project uses AI for writing code.

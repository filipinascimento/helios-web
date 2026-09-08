# UI-free categorical colors

This example assigns custom colors from a string node attribute without
creating `HeliosUI` or showing Helios side panels.

The important sequence is:

1. Write the string attribute.
2. Call `network.categorizeNodeAttribute(...)`.
3. Read the generated label/ID dictionary.
4. Build the categorical mapper domain from dictionary IDs and the range from
   custom colors keyed by the original labels.
5. Call `setChannelConfig(...)` after `await helios.ready`.

Run the Vite dev server and open:

```text
http://localhost:5173/docs/examples/categorical-colors-no-ui/?renderer=webgl
```

The explicit `renderer=webgl` query is useful for fallback testing and can be
omitted in an application that should use Helios' default renderer selection.

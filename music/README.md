# Music library

Drop licensed tracks (mp3/wav) in this folder and list them in `library.json`:

```json
{ "tracks": [ { "file": "dark-1.mp3", "mood": "dark-cinematic", "license": "CC0", "attribution": "Artist - Title (source URL)" } ] }
```

The pipeline picks a track whose `mood` matches the niche profile (`musicMood`) and ducks it under the narration.
With an empty library it falls back to the built-in drone. Never add tracks you do not have rights to; YouTube Content ID claims will block monetisation.

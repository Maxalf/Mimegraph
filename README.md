# Mimeograph

A browser party game for 3 to 16 players. Draw, explain or act out a term before the sand runs out.
It follows the rules of the board game *Activity* (Piatnik), with its own name, artwork and English word lists.
It is an unofficial fan project, not affiliated with Piatnik.

## Publish on GitHub Pages

1. Create a repository and upload everything in this folder. `index.html` must be at the top level.
2. Open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
3. After a minute or two the game is at `https://YOUR-NAME.github.io/YOUR-REPOSITORY/`.

There is nothing to build.

## How online rooms work

- The host's browser runs the game, and the other players connect to it directly (WebRTC).
- Players find each other through the free public PeerJS server. Room traffic does not go through GitHub.
- The host has to keep the page open. After a reload, the room reopens by itself.
- Camera and microphone need HTTPS, which GitHub Pages provides. They are only on while someone is performing.
- To use your own PeerJS server, add this line before `app.js` in `index.html`:
  `<script>window.MIMEO_PEER = { host: 'example.com', port: 443, path: '/', secure: true }</script>`

## Files

| File | What it holds |
| --- | --- |
| `words.js` | Word lists by deck (3, 4, 5) and mode. Edit these to add terms. |
| `engine.js` | Rules, board layout, guess checking |
| `app.js` | Screens, board drawing, online connection |
| `style.css` | Look |

`peerjs.min.js` and the fonts are open source. Their licences are in `licenses/`.

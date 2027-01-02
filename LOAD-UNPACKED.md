# Install the extension by hand

Most people should install the extension from the
[Chrome Web Store](https://chromewebstore.google.com/detail/sesame/aodkkjabifjcbppgccgjidcmaiamddla),
because the browser then updates it. Is the version in the store older than 0.7.0?
Then install 0.7.0 by hand if you want to use passkeys. A copy you install by hand
connects to Sesame in the same way, but you have to update it yourself.

## Install a release

1. Download `sesame-extension-0.7.0-chromium.zip` from the
   [0.7.0 release](https://github.com/usesesame/sesame-browser-extension/releases/tag/v0.7.0).
   It works with Sesame desktop 0.10.0. Look at the
   [list of releases](https://github.com/usesesame/sesame-browser-extension/releases)
   for a newer one.
2. Unzip it into a folder you can keep.
3. Open the extensions page in your browser and turn on Developer mode.
4. Choose **Load unpacked** and select that folder.

## Update it

1. Close the browser.
2. Replace the files in the same folder with the new ones.
3. Open the browser again with the same profile.
4. On the extensions page, choose **Reload** next to Sesame. Do this even if the
   new version number already appears.

## Load your own build

Use made-up logins with a build of your own. Build the extension, then select
one of these folders with **Load unpacked**:

- Chrome: `dist/chrome`
- Edge: `dist/edge`

The source folder itself can't be loaded, because it has no `manifest.json`. The
right folder holds `manifest.json`, `popup.html`, the `icons` folder and the
script that `background.service_worker` names in the manifest. That script is
`background.js` in your own build, and its name can include the version in a
downloaded release.

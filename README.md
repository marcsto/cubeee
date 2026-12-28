# cubeee

cubeee is a browser-based F2L trainer with 41 standard cases and 24 advanced cases. Practice with white down and green facing you. Cross + F2L records the white cross and each pair as a separate split so you can review, compare, and retry pairs.

Open [cubeee](https://marc.ai/cubeee/) in Chrome or Edge to pair a GAN i4. Turn the white face to wake it and choose **Connect GAN i4**. If the browser asks for the Bluetooth MAC address, use the address shown in CubeStation's device details and disconnect CubeStation before pairing. Connect once while signed in to save the cube's address to your account. On a different computer, sign in with the same account and select the cube in the browser's Bluetooth picker.

In F2L Practice, turn on **Virtual cube** to load each case immediately. Watch the on-screen cube and turn your connected GAN with white down and green facing you. On the completed pair's review screen, turn the top layer counterclockwise (U′) to retry or clockwise (U) for the next case. The left and right faces also advance to the next case. You can retry or advance to another case from any physical position. Turn off **Virtual cube** to return to guided setup using your GAN's current position.

F2L Practice lists the target corner and edge colors separately. Choose **Find pair** to outline both pieces on the cube. In random practice, **Show slot** also marks where they go. Random practice varies the target slot across all four sides and varies the top-layer alignment when the target corner or edge is on top. **Next case** deals a new position. **Try again** repeats the same start. Picking a case from the library opens its standard front-right setup.

In a **Cross + F2L** solve breakdown, select a pair and choose **Practice this pair**. Virtual cube is on by default and loads the exact position from that split, including the earlier pairs. Solve it using your connected GAN or the on-screen controls. On the result screen, turn the top layer to retry the same pair; left and right turns are ignored. **Restart pair** resets an unfinished attempt, and **Back to breakdown** lets you pick another pair. Turn off **Virtual cube** for guided setup on your physical cube.

In both F2L Practice and Cross + F2L pair practice, drag the virtual cube with a finger or mouse to inspect another angle. When your GAN i4 sends gyroscope readings, **Rotation tracking** lets the view follow the physical cube. To set the level view, hold the cube flat with white down and green facing you, then choose **Align view**. The left, right, and top shortcuts use the faces from that grip. GAN i4's Burst mode keeps the gyroscope on.

With the GAN disconnected, use the face buttons or the U, R, F, D, L, and B keys. Hold Shift for a counterclockwise turn or Alt for a half turn. The first detected turn stops the thinking timer and starts the execution timer. Quick consecutive quarter turns in the same direction count as a half turn.

Solutions stay visible during practice. As you turn the cube, each solution underlines its matching moves in green. In pair practice, open **Grip** below the solutions to choose the front and top colors. The walkthrough and notation use that grip, and cubeee remembers it with your preferred solution.

The suggested solutions include algorithms from the [CubeSkills F2L guide](https://www.cubeskills.com/uploads/pdf/tutorials/f2l.pdf) by Feliks Zemdegs and Andy Klise. They cover all 41 standard cases and appear in Cross + F2L review when they solve the split and preserve the completed pieces. Opening U turns are aligned to the current setup.

Open **Practice → 2-Look OLL** for 10 cases that orient the yellow edges and corners, or **2-Look PLL** for six cases that place them. Pick a case for repeated practice or shuffle the cases for one look. The algorithm appears automatically for each position and stays visible after you finish.

OLL follows [J Perm’s 2-look OLL tutorial](https://youtu.be/GhmYBgLoQQg). In shuffled and mixed practice, an opening U turn may line up the case. Lowercase **f** turns both front layers together, and **x** rotates the whole cube like an R turn. For these cases, a second line shows the equivalent turns with white down and green in front. Follow either line. PLL draws on the [CubeSkills four-look guide](https://www.cubeskills.com/uploads/pdf/tutorials/4-look-last-layer.pdf) and [one-handed PLL guide](https://www.cubeskills.com/uploads/pdf/tutorials/onehanded-pll-algorithms.pdf).

In **Mixed Last Layer**, start with the first two layers solved and finish the cube. cubeee skips looks that are already done and prompts for a final U turn when needed. The timer records recognition and execution for each look. Choose **Try again** to repeat the same position or **New scramble** to get another.

After completing **2-Look OLL**, **2-Look PLL**, or **Mixed Last Layer**, turn the top layer counterclockwise (U′) to retry the same position or clockwise (U) for the next case or a new scramble. These shortcuts also work with the on-screen controls and keyboard.

After pairing, turn the white face to wake your cube. Click **Reconnect Cube** or press **Space** to connect directly while the tab stays open. Browsers with `getDevices()` can restore that shortcut after a reload. If the browser also supports `watchAdvertisements()`, cubeee reconnects automatically when the cube advertises while the tab is visible. Other browsers need the picker again after a reload. Use **Choose cube…** to select a different cube or renew permission.

When you reload a connected tab, cubeee tries to resume that cube as soon as the browser returns its saved permission. If Chrome on Android asks you to select the cube after each reload, enable **Use the new permissions backend for Web Bluetooth** at `chrome://flags/#enable-web-bluetooth-new-permissions-backend`, relaunch Chrome, and select the cube once more.

The Bluetooth button shows the cube’s reported battery percentage on every page. After disconnecting, it shows the last reading saved in this browser. After 15 minutes without a face turn, cubeee disconnects. With automatic reconnect enabled, leave the tab visible and turn the white face when you return. Choosing **Disconnect** manually pauses automatic reconnect until you click **Reconnect Cube** or press **Space** in that tab.

**Sync state** reads the sticker positions stored in the GAN. If your physical cube is fully solved and the live view still shows a scramble after syncing, open **GAN i4 connected → Calibrate solved cube…**. Check all six faces, choose **My cube is solved**, and keep the cube still while cubeee verifies the new position.

## History

Sign in with Google to sync completed F2L practice, Cross + F2L solves, pair retries, preferred algorithms, and the practice filter across computers. In **History → Case practice**, pick a day to see which cases you completed and how many reps you did. Choose **Practice these cases** to review that day's set. Open **All attempts** to reopen a saved Cross + F2L solve or export a date range as JSON. Guest attempts and preferences stay in the browser. History shows the latest 250 attempts, and account exports can include older attempts.

## Development

```sh
npm ci
npm run dev
npm run build
npm run build:pages
```

`node scripts/generate-cases.js` rebuilds the case catalog. Its solutions use face turns and preserve the white cross and any already solved slots in the case.

The GitHub Pages workflow builds with the `/cubeee/` base path. Firebase uses the Spark plan with Google Authentication and a Firestore Standard database. `src/firebase-config.json` holds the public web SDK configuration. Firestore rules scope each document to the owning Google account's Firebase UID. To deploy rules from a Firebase CLI session with access to the project, run `firebase deploy --only firestore:rules --project cubeee-marcsto`.

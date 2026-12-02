# Chief of Noumenon phone app: privacy

This page covers the Chief of Noumenon phone app for iPhone and Android. It is a template prepared for the
publisher, not legal advice. Items in [BRACKETS] are for the publisher to fill in.

Publisher: [LEGAL NAME OF THE PUBLISHER]
Contact: [CONTACT EMAIL]
Governing law: [JURISDICTION]
Last updated: 2026-12-02

## The short version

The app is a remote control for a Chief of Noumenon server that you run yourself. It talks only to that server.
The publisher of the app does not operate a service for it, does not receive your conversations, and does not
collect analytics, advertising identifiers or crash reports from the app.

## What the app stores on your phone

- The address of your own server and the device credential it issued when you paired the phone. These are kept
  in the phone's secure storage (the iOS Keychain or the Android Keystore).
- Your interface choices, such as language and light or dark appearance.
- In demo mode: one setting that says demo mode is on. Demo mode shows sample content only and sends nothing.

Conversations, bots, files and settings live on your server. The app shows them while you use it and does not
keep a separate copy beyond what the screen needs.

## What the app sends, and to whom

- To your own server only: the messages you write, the files or photos you choose to attach, your answers to
  approval requests, and the requests needed to show your conversations and bots.
- To nobody else. The app contains no third-party analytics, advertising or tracking code.

What your server then does with a message (for example, sending it to an AI provider you configured) is decided
by your server's own settings. See the project's privacy document for the server:
https://github.com/Noumenon-ai/chief-of-noumenon/blob/main/docs/PRIVACY.md

## Permissions the app asks for

- Camera: only to scan the pairing QR code shown by your own server.
- Photos: only when you choose a photo to attach to a message.
- Local network: only to reach your own server when you paired it with an address on your network.

The app does not use the microphone, your location, your contacts or advertising tracking.

## Your choices

- Sign out in the app's Settings to remove the server address and the device credential from the phone.
- Revoke the phone from your server (Settings, Devices) to end its access at once.
- Delete the app to remove everything it stored on the phone.
- Your conversations and bots are on your own server; you delete or export them there.

## Children

The app is a tool for running your own software and is not directed at children.

## Changes

Changes to this page are published in the project's repository with the date above.

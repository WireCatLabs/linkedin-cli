### Fixed

- **A video post waits until LinkedIn has processed the video.** After the upload, `posts create` reads the video's
  status every 5 seconds, for up to two minutes, and posts only once LinkedIn says it is ready. A video LinkedIn
  cannot process, or one still processing after two minutes, posts nothing and says so (`posts.video-failed`,
  `posts.video-processing`). Video posting is now tried on a real account: the upload, the post and its delete.
- **A sync or a posts command that its deadline or a signal stops now closes the local store too.**
- **Refusals name the command to run with your profile**, such as ``run `lnkd personal session start` again``, and
  the flag a refusal is about, such as `--title`.

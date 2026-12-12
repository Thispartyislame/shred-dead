// Loads this area's scripts in order (owner: see CLAUDE.md). Add files here.
(function (files) { files.forEach(function (f) { document.write('<script src="js/audio/' + f + '.js"><\/script>'); }); })([
  'theory', 'songs', 'synth', 'band', 'sfx', 'audio'
]);

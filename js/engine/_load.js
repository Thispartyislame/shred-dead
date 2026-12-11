// Loads this area's scripts in order (owner: see CLAUDE.md). Add files here.
(function (files) { files.forEach(function (f) { document.write('<script src="js/engine/' + f + '.js"><\/script>'); }); })([
  'collide', 'world', 'render'
]);

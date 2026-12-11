// Loads this area's scripts in order (owner: see CLAUDE.md). Add files here. boot.js stays last.
(function (files) { files.forEach(function (f) { document.write('<script src="js/ui/' + f + '.js"><\/script>'); }); })([
  'font', 'layout', 'hud', 'menus', 'boot'
]);

// Loads this area's scripts in order (owner: dev-world). Add files here.
(function (files) { files.forEach(function (f) { document.write('<script src="js/world/' + f + '.js"><\/script>'); }); })([
  'sprites',
  'levels/gig',
  'levels/test_room'
]);

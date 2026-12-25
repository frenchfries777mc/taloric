// data/model-versions.json 의 사본이다. 직접 고치지 말고 node tools/models/sync.js 로 만든다.
(function (root) {
  'use strict';
  var D = {
    "versions": {
      "metis": "1.0",
      "fledge": "1.0",
      "finch": "1.0"
    },
    "names": {
      "metis": "Taloric Metis 1.0",
      "fledge": "Taloric Fledge 1.0",
      "finch": "Taloric Finch 1.0"
    }
  };
  var api = { versions: D.versions, names: D.names, name: function (id) { return D.names[id] || D.names.metis; } };
  root.TaloricModelVersions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

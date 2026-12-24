const { DOCUMENT_TYPES, TEMPLATES, createDocument } = require("./templates");
const engine = require("./engine");

module.exports = {
  DOCUMENT_TYPES,
  TEMPLATES,
  createDocument,
  ...engine,
};

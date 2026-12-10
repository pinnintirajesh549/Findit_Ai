const express = require("express");
const { configureApp } = require("./appFactory");

// Vercel Express entrypoint: instantiate Express directly and export the app function
const app = express();
configureApp(app);

module.exports = app;

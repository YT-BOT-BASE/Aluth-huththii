const express = require('express');
const app = express();
const path = require('path');
const bodyParser = require("body-parser");
const PORT = process.env.PORT || 8002;
let code = require('./pair');

require('events').EventEmitter.defaultMaxListeners = 500;

app.use('/code', code);
app.use('/pair', async (req, res, next) => {
    res.sendFile(path.join(__dirname, 'pair.html'));
});
app.use('/', async (req, res, next) => {
    res.sendFile(path.join(__dirname, 'main.html'));
});

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

app.listen(PORT, () => {
    console.log(`
╔══════════════════════════════╗
║     🤖 SO MINI BOT ✨       ║
║  Created by Shanuka Shameen  ║
╚══════════════════════════════╝
Server running on port: ${PORT}
    `);
});

module.exports = app;
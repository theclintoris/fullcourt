'use strict';

const nba = require('../../electron/nba-service.cjs');
const league = require('../../electron/league-service.cjs');
const video = require('../../electron/video-service.cjs');
const { createRecordsService } = require('../../electron/records-core.cjs');

module.exports = {
  ...nba,
  ...league,
  ...video,
  createRecordsService,
};

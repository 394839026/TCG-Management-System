const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 8000;

const memoryDB = {
  users: [],
  inventories: [],
  userInventories: [],
  teams: [],
  decks: [],
  shops: [],
  orders: [],
  trades: [],
  favorites: [],
  friends: [],
  activities: [],
  notifications: [],
  cardTypes: [],
  tasks: [],
  userTasks: [],
  announcements: [],
  platformStoreItems: [],
  platformStoreRedemptions: [],
  gachaProbabilities: [],
  gachaRecords: [],
  music: [],
  backpack: [],
  groupChats: [],
  shopConversations: [],
  inventoryViewRequests: [],
  teamInvites: [],
  teamJoinRequests: [],
  tradeMessages: [],
  userStatsHistory: [],
  userCollectionProgress: [],
  shopInventoryItems: [],
};

let nextId = 1;
function generateId() {
  return 'mem-' + Date.now() + '-' + nextId++;
}

function findById(collection, id) {
  return collection.find(item => item._id === id || item.id === id);
}

function findOne(collection, query) {
  return collection.find(item => {
    for (const key in query) {
      if (key === '_id' || key === 'id') {
        if (item._id !== query[key] && item.id !== query[key]) return false;
      } else if (key === '$or') {
        let matched = false;
        for (const orQuery of query.$or) {
          let orMatched = true;
          for (const orKey in orQuery) {
            if (orKey === '_id' || orKey === 'id') {
              if (item._id !== orQuery[orKey] && item.id !== orQuery[orKey]) {
                orMatched = false;
                break;
              }
            } else if (item[orKey] !== orQuery[orKey]) {
              orMatched = false;
              break;

const express = require("express");
const app = express();
const cors = require("cors");
app.use(cors());
const path = require("path");

app.use(express.static(__dirname));
const PORT = process.env.PORT || 3000;

let users = {};
let history = [];
let game = {
  status: "waiting",
  timeLeft: 15,
  players: [],
  startPrice: null,
  endPrice: null,
  result: null
};

const http = require("http");
const { Server } = require("socket.io");

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

// fake BTC price (we replace later with real API)
const https = require("https");
io.on("connection", (socket) => {
  console.log("🔥 Client connected:", socket.id);
});

setInterval(() => {
  getBTCPrice((price) => {
    io.emit("priceUpdate", price);
  });
}, 1000);

function getBTCPrice(callback) {
  https.get(
    "https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT",
    (res) => {
      let data = "";

      res.on("data", (chunk) => {
        data += chunk;
      });

      res.on("end", () => {
        try {
          const json = JSON.parse(data);
          callback(Number(json.price));
        } catch (e) {
          console.log("⚠️ Binance error, fallback price");
          callback(30000); // fallback price
        }
      });
    }
  ).on("error", () => {
    console.log("⚠️ API failed");
    callback(30000);
  });
}

function startGame() {
  console.log("🟡 New Arena Started");

  game.status = "waiting";
  game.timeLeft = 15;
  game.players = [];
  addBots();
  game.result = null;

  // get start price FIRST
  getBTCPrice((price) => {
    game.startPrice = price;

    game.playerCount = game.players.length;

    let totalPool = 0;
    game.players.forEach(p => totalPool += p.amount);

    game.totalPool = totalPool;

    io.emit("gameUpdate", game);

    console.log("🔒 Start Price:", price);

    let countdown = setInterval(() => {
      game.timeLeft--;

        game.playerCount = game.players.length;

        let totalPool = 0;
        game.players.forEach(p => totalPool += p.amount);
        game.totalPool = totalPool;
        
      io.emit("gameUpdate", game); // 🔥 real-time update

      if (game.timeLeft <= 0) {
        clearInterval(countdown);

        game.status = "running";

        // after 10 sec, end round
        setTimeout(() => {
          getBTCPrice((endPrice) => {
            game.endPrice = endPrice;

            game.result =
              game.endPrice > game.startPrice ? "up" : "down";

            history.unshift(game.result); // add newest at front

            // keep only last 10
            if (history.length > 10) {
            history.pop();
            }

            game.history = history;

            console.log("📊 Result:", game.result);
            io.emit("gameUpdate", game);
            
            // payout
            const payout = calculatePayout();
            game.payout = payout;

            setTimeout(startGame, 5000);
          });
        }, 10000);
      }
    }, 1000);
  });
}

function calculatePayout() {
  let totalPool = 0;

  game.players.forEach((p) => {
    totalPool += p.amount;
  });

  const winners = game.players.filter(
    (p) => p.choice === game.result
  );

  const fee = totalPool * 0.1;
  const rewardPool = totalPool - fee;

  if (winners.length > 0) {
    const reward = rewardPool / winners.length;

    winners.forEach((winner) => {
      if (!winner.isBot && users[winner.id]) {
        users[winner.id].balance += reward;
      }
    });
  }

  console.log("💰 Pool:", totalPool);
  console.log("🏆 Winners:", winners.length);

  return {
    totalPool,
    winners: winners.length,
    fee
  };
}

function addBots() {
  const botCount = Math.floor(Math.random() * 10) + 5; // 5–15 bots

  for (let i = 0; i < botCount; i++) {
    const choice = Math.random() > 0.5 ? "up" : "down";
    const amount = Math.floor(Math.random() * 20) + 1;

    game.players.push({
      id: "bot_" + i,
      choice,
      amount,
      isBot: true
    });
  }

  console.log("🤖 Bots joined:", botCount);
}

startGame();

// join arena
app.get("/join", (req, res) => {
  const { id, choice, amount } = req.query;

  if (!users[id]) {
    return res.json({ error: "User not found" });
  }

  if (game.status !== "waiting") {
    return res.json({ error: "Game already started" });
  }

  // ❌ prevent duplicate bet
  const alreadyJoined = game.players.find(p => p.id === id);
  if (alreadyJoined) {
    return res.json({ error: "Already joined this round" });
  }

  if (game.players.length >= 100) {
    return res.json({ error: "Arena full" });
  }

  const bet = Number(amount);

  if (bet < 1 || bet > 100) {
    return res.json({ error: "Invalid amount" });
  }

  if (users[id].balance < bet) {
    return res.json({ error: "Insufficient balance" });
  }

  users[id].balance -= bet;

  game.players.push({
    id,
    choice,
    amount: bet
  });

  res.json({
    message: "Joined arena",
    balance: users[id].balance
  });
});

// create user
app.get("/create-user", (req, res) => {
  const { id } = req.query;

  if (!id) {
    return res.json({ error: "User ID required" });
  }

  if (!users[id]) {
    users[id] = {
      id,
      balance: 1000 // starting balance
    };
  }

  res.json(users[id]);
});

// get game
app.get("/game", (req, res) => {
  res.json(game);
});

//check balance
app.get("/balance", (req, res) => {
  const { id } = req.query;
  res.json(users[id]);
});

app.get("/leaderboard", (req, res) => {
  const list = Object.values(users);

  // sort by balance (highest first)
  list.sort((a, b) => b.balance - a.balance);

  // top 5 only
  const top = list.slice(0, 5);

  res.json(top);
});

server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
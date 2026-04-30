// ================================================================
// FORK Game Engine — Vanilla JS
// Ported from: Fork sim v1.0/fork-digital/src/context/GameState.jsx
// ================================================================

const FORK_UPDATE_CARDS = [
  { id: 1, title: 'EIP 001 | Governance',
    optionA: { title: 'Code is Law: Keep Protocol Slashing. Everyone gains 2 TK.', effect: 'EIP_001_A' },
    optionB: { title: 'Social Consensus: Enable Free Role Switching.', effect: 'EIP_001_B' } },
  { id: 2, title: 'The Halving',
    optionA: { title: 'Deflation: Work rewards halved to 0 TK (round down).', effect: 'HALVING_A' },
    optionB: { title: 'Inflation: Work stays same, Gas Fees increase to 4 TK.', effect: 'HALVING_B' } },
  { id: 3, title: 'Genesis Airdrop',
    optionA: { title: 'Equal Distribution: Every player receives 5 TK from the bank.', effect: 'AIRDROP_A' },
    optionB: { title: 'Targeted Growth: Only the two players with fewest tokens get 10 TK.', effect: 'AIRDROP_B' } },
  { id: 4, title: 'Flash Hack',
    optionA: { title: 'Self-Insurance: Every player pays 3 TK to patch the bug.', effect: 'HACK_A' },
    optionB: { title: 'The Sacrifice: One random player loses 15 TK.', effect: 'HACK_B' } },
  { id: 5, title: 'Proof of Stake',
    optionA: { title: 'Keep PoW: Miners keep solving puzzles for fees.', effect: 'POS_A' },
    optionB: { title: 'Transition to PoS: Player with most TK collects fees instead.', effect: 'POS_B' } },
  { id: 6, title: 'The Big Burn',
    optionA: { title: 'Token Burn: Treasury loses half. Work disabled for 1 round.', effect: 'BURN_A' },
    optionB: { title: 'Liquidity Injection: Treasury doubles. Work rewards doubled 1 round.', effect: 'BURN_B' } },
  { id: 7, title: 'Layer 2 Scaling',
    optionA: { title: 'Fast Track: Gas fees reduced to 0 for next 5 transactions.', effect: 'L2_A' },
    optionB: { title: 'Security First: Keep fees at 2 TK, but Secure actions are free.', effect: 'L2_B' } },
  { id: 8, title: 'Dark Pool Trade',
    optionA: { title: 'Privacy: The Whale can send tokens without others knowing the amount.', effect: 'DARK_A' },
    optionB: { title: 'Transparency: All transactions must be announced. Forgetting = lose 5 TK.', effect: 'DARK_B' } },
  { id: 9, title: 'The Hard Fork',
    optionA: { title: 'Chain A: Stay on original rules. Miners gain 5 TK.', effect: 'FORK_A' },
    optionB: { title: 'Chain B: Move to new rules. Validators gain 5 TK. Others lose 5 TK.', effect: 'FORK_B' } },
  { id: 10, title: 'Oracle Failure',
    optionA: { title: 'Trust the Math: Security level resets to 1. Corruption is now cheap.', effect: 'ORACLE_A' },
    optionB: { title: 'Trust the People: Security level +10. Corruption is now very expensive.', effect: 'ORACLE_B' } },
];

const forkShuffle = (array) => [...array].sort(() => Math.random() - 0.5);

// Build a simple arithmetic puzzle for the miner race: equation + 4 answers
// (one correct, three plausibly-close distractors), plus the correct index.
function forkGeneratePuzzle() {
  const ops = ['+', '-', '×'];
  const op = ops[Math.floor(Math.random() * ops.length)];
  let a, b, answer;
  if (op === '+') {
    a = 5 + Math.floor(Math.random() * 20);
    b = 5 + Math.floor(Math.random() * 20);
    answer = a + b;
  } else if (op === '-') {
    a = 15 + Math.floor(Math.random() * 35);
    b = Math.floor(Math.random() * a);
    answer = a - b;
  } else {
    a = 2 + Math.floor(Math.random() * 9);
    b = 2 + Math.floor(Math.random() * 9);
    answer = a * b;
  }
  const answers = [answer];
  let guard = 0;
  while (answers.length < 4 && guard++ < 50) {
    const delta = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 6));
    const wrong = answer + delta;
    if (wrong >= 0 && !answers.includes(wrong)) answers.push(wrong);
  }
  while (answers.length < 4) answers.push(answer + answers.length); // fallback
  for (let i = answers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [answers[i], answers[j]] = [answers[j], answers[i]];
  }
  return {
    equation: `${a} ${op} ${b} = ?`,
    answers,
    correctIdx: answers.indexOf(answer),
  };
}

const FORK_DEFAULT_SETTINGS = {
  maxRounds: 10,
  mintReward: 1,
  secureCost: 2,
  secureGain: 1,
  gasFee: 2,
  treasuryStart: 100,
  posReward: 2,
  defenseRewardPool: 10,
  dwellMs: 2000,
  puzzleRaceMs: 3000,
  roles: {
    miner:     { startingTokens: 20, voteWeight: 1, attackSuccessPenalty: 5, attackFailPenalty: 0 },
    whale:     { startingTokens: 60, voteWeight: 1, attackSuccessPenalty: 5, attackFailPenalty: 0 },
    developer: { startingTokens: 15, voteWeight: 1, attackSuccessPenalty: 5, attackFailPenalty: 0 },
    validator: { startingTokens: 25, voteWeight: 1, attackSuccessPenalty: 5, attackFailPenalty: 0 },
  }
};

function forkCreateInitialState(settings) {
  settings = settings || FORK_DEFAULT_SETTINGS;
  return {
    round: 1,
    securityLevel: 5,
    treasury: settings.treasuryStart,
    settings,
    players: [
      { id: 1, name: 'Miner 1',    role: 'miner',     balance: settings.roles.miner.startingTokens,     history: [] },
      { id: 2, name: 'Miner 2',    role: 'miner',     balance: settings.roles.miner.startingTokens,     history: [] },
      { id: 3, name: 'Whale',      role: 'whale',     balance: settings.roles.whale.startingTokens,     history: [] },
      { id: 4, name: 'Developer',  role: 'developer', balance: settings.roles.developer.startingTokens, history: [] },
    ],
    currentTurnPlayerIndex: 0,
    phase: 'PRE_GAME',
    pendingAction: null,
    deck: forkShuffle(FORK_UPDATE_CARDS),
    drawnCards: [],
    winner: null,
    logs: ['Game initialized. Welcome to FORK.'],
  };
}

function forkGameReducer(state, action) {
  const addLog = (msg) => [msg, ...state.logs].slice(0, 50);
  const clonePlayers = () => state.players.map(p => ({ ...p, history: [...p.history] }));

  const nextTurn = (ns) => {
    let ni = ns.currentTurnPlayerIndex + 1;
    if (ni >= ns.players.length) {
      ns.phase = 'END_ROUND';
      let cards = [...ns.deck];
      let drawn = cards.splice(0, 1);
      if (drawn.length < 1) { cards = forkShuffle(FORK_UPDATE_CARDS); drawn = cards.splice(0, 1); }
      ns.deck = cards;
      ns.drawnCards = drawn;
      ns.logs = addLog(`Round ${ns.round} ends. Developer draws an Update Card.`);
      return ns;
    }
    ns.currentTurnPlayerIndex = ni;
    ns.logs = addLog(`Player ${ni + 1} (${ns.players[ni].role})'s turn.`);
    return ns;
  };

  switch (action.type) {

    case 'FINISH_PRE_GAME':
      return { ...state, phase: 'START_ROUND' };

    case 'START_ROUND_PAYOUTS': {
      let players = clonePlayers(), treasury = state.treasury;
      const reward = state.settings.posReward;
      players.forEach(p => {
        if (p.role === 'validator' && treasury >= reward) {
          p.balance += reward; treasury -= reward;
          p.history = [{ amount: reward, reason: 'PoS Reward' }, ...p.history].slice(0, 10);
        }
      });
      return { ...state, players, treasury, phase: 'TURN',
               logs: addLog(`Round ${state.round} starts. Validators +${reward} TK each.`) };
    }

    case 'ACTION_WORK_MINT': {
      let players = clonePlayers(), pIdx = state.currentTurnPlayerIndex;
      const reward = state.settings.mintReward;
      if (state.treasury >= reward) {
        players[pIdx].balance += reward;
        players[pIdx].history = [{ amount: reward, reason: 'Work/Mint' }, ...players[pIdx].history].slice(0, 10);
        return nextTurn({ ...state, players, treasury: state.treasury - reward,
                         logs: addLog(`${players[pIdx].name} worked → +${reward} TK.`) });
      }
      return { ...state, logs: addLog(`Treasury empty — ${state.players[pIdx].name} cannot work!`) };
    }

    case 'ACTION_SECURE': {
      let players = clonePlayers(), pIdx = state.currentTurnPlayerIndex;
      const cost = state.settings.secureCost, gain = state.settings.secureGain;
      if (players[pIdx].balance >= cost) {
        players[pIdx].balance -= cost;
        players[pIdx].history = [{ amount: -cost, reason: 'Secure Network' }, ...players[pIdx].history].slice(0, 10);
        const ns = state.securityLevel + gain;
        return nextTurn({ ...state, players, treasury: state.treasury + cost, securityLevel: ns,
                         logs: addLog(`${players[pIdx].name} secured the network. Security → ${ns}.`) });
      }
      return { ...state, logs: addLog(`${state.players[pIdx].name} cannot afford Secure (need ${cost} TK).`) };
    }

    case 'ACTION_TRANSACT_INIT': {
      let players = clonePlayers();
      const { targetPlayerId, amount } = action.payload;
      const pIdx = action.payload.senderIdx !== undefined ? action.payload.senderIdx : state.currentTurnPlayerIndex;
      const fee = state.settings.gasFee, totalCost = amount + fee;
      if (players[pIdx].balance >= totalCost) {
        players[pIdx].balance -= totalCost;
        players[pIdx].history = [{ amount: -totalCost, reason: `→ P${targetPlayerId}` }, ...players[pIdx].history].slice(0, 10);
        const puzzle = forkGeneratePuzzle();
        return { ...state, players, phase: 'PUZZLE_RACE',
                 pendingAction: { type: 'TRANSACT', amount, targetPlayerId, senderIdx: pIdx, fee },
                 puzzle,
                 logs: addLog(`${players[pIdx].name} sends ${amount} TK! ⚡ PUZZLE RACE begins! ${puzzle.equation}`) };
      }
      return { ...state, logs: addLog(`${state.players[pIdx].name} cannot afford Transact (need ${totalCost} TK).`) };
    }

    case 'RESOLVE_PUZZLE_RACE': {
      const { winnerMinerId, chosenAnswerIdx } = action.payload;
      // If a chosen answer is provided, it must be correct; otherwise ignore
      // (so wrong guesses don't end the race — miners can keep trying).
      if (state.puzzle && chosenAnswerIdx !== undefined &&
          chosenAnswerIdx !== state.puzzle.correctIdx) {
        const who = state.players.find(p => p.id === winnerMinerId);
        return { ...state, logs: addLog(`${who ? who.name : 'Miner'} picked wrong answer.`) };
      }
      let players = clonePlayers();
      const winnerIdx = players.findIndex(p => p.id === winnerMinerId);
      const fee = (state.pendingAction && state.pendingAction.fee) || state.settings.gasFee;
      players[winnerIdx].balance += fee;
      players[winnerIdx].history = [{ amount: fee, reason: 'Race Win Fee' }, ...players[winnerIdx].history].slice(0, 10);
      const targetIdx = players.findIndex(p => p.id === state.pendingAction.targetPlayerId);
      players[targetIdx].balance += state.pendingAction.amount;
      players[targetIdx].history = [{ amount: state.pendingAction.amount, reason: 'Received TK' }, ...players[targetIdx].history].slice(0, 10);
      const ns = { ...state, players, phase: 'TURN', pendingAction: null, puzzle: null,
                   logs: addLog(`${players[winnerIdx].name} solved it! Transaction complete.`) };
      if (state.pendingAction.senderIdx === state.currentTurnPlayerIndex) return nextTurn(ns);
      return ns;
    }

    case 'ACTION_CORRUPT_INIT': {
      let players = clonePlayers(), pIdx = state.currentTurnPlayerIndex;
      const cost = state.securityLevel;
      if (players[pIdx].balance >= cost) {
        players[pIdx].balance -= cost;
        players[pIdx].history = [{ amount: -cost, reason: '51% Attack' }, ...players[pIdx].history].slice(0, 10);
        return { ...state, players, phase: '51_ATTACK_VOTE',
                 pendingAction: { attackerIdx: pIdx, cost, votes: {} },
                 logs: addLog(`🚨 ${players[pIdx].name} initiates 51% Attack! Everyone votes.`) };
      }
      return { ...state, logs: addLog(`${state.players[pIdx].name} cannot afford Attack (need ${cost} TK = Security).`) };
    }

    case 'SUBMIT_ATTACK_VOTE': {
      const { voterId, vote } = action.payload;
      const pa = { ...state.pendingAction, votes: { ...state.pendingAction.votes, [voterId]: vote } };
      // Attacker doesn't vote, so the vote is resolved once every other player has voted.
      if (Object.keys(pa.votes).length >= state.players.length - 1) {
        let players = clonePlayers(), treasury = state.treasury;
        let yesVotes = 0, noVotes = 0;
        Object.entries(pa.votes).forEach(([vId, v]) => {
          const voter = players.find(p => p.id === parseInt(vId));
          const w = ((state.settings.roles[voter.role]) || {}).voteWeight || 1;
          if (v === 'YES') yesVotes += w; else noVotes += w;
        });
        let logs;
        if (yesVotes > noVotes) {
          let penaltySum = 0;
          players.forEach(p => {
            if (pa.votes[p.id] === 'NO') {
              const pen = ((state.settings.roles[p.role]) || {}).attackSuccessPenalty || 5;
              const paid = Math.min(p.balance, pen);
              p.balance -= paid; penaltySum += paid;
              if (paid > 0) p.history = [{ amount: -paid, reason: 'Attack Penalty' }, ...p.history].slice(0, 10);
            }
          });
          const receivers = [players[pa.attackerIdx], ...players.filter(p => pa.votes[p.id] === 'YES')];
          const split = receivers.length ? Math.floor(penaltySum / receivers.length) : 0;
          if (split > 0) receivers.forEach(r => { r.balance += split; r.history = [{ amount: split, reason: 'Attack Loot' }, ...r.history].slice(0, 10); });
          logs = addLog(`🔴 51% Attack SUCCEEDED! NO-voters penalized. Loot distributed.`);
        } else {
          players.forEach(p => {
            if (pa.votes[p.id] === 'YES' || players.indexOf(p) === pa.attackerIdx) {
              const pen = ((state.settings.roles[p.role]) || {}).attackFailPenalty || 0;
              const paid = Math.min(p.balance, pen);
              p.balance -= paid; treasury += paid;
              if (paid > 0) p.history = [{ amount: -paid, reason: 'Attack Fail Pen' }, ...p.history].slice(0, 10);
            }
          });
          treasury += pa.cost;
          const noVoters = players.filter(p => pa.votes[p.id] === 'NO');
          const pool = state.settings.defenseRewardPool;
          if (treasury >= pool && noVoters.length > 0) {
            treasury -= pool;
            const split = Math.floor(pool / noVoters.length);
            if (split > 0) noVoters.forEach(nv => { nv.balance += split; nv.history = [{ amount: split, reason: 'Defense Reward' }, ...nv.history].slice(0, 10); });
          }
          logs = addLog(`🟢 51% Attack FAILED! Network defended. Defenders rewarded.`);
        }
        return nextTurn({ ...state, players, treasury, phase: 'TURN', pendingAction: null, logs });
      }
      return { ...state, pendingAction: pa, logs: addLog(`Player ${voterId} voted ${vote}.`) };
    }

    case 'DEVELOPER_CHOOSE_UPDATE': {
      const { proposedOption, title } = action.payload;
      return { ...state, phase: 'UPDATE_VOTE',
               pendingAction: { proposedOption, title, votes: {} },
               logs: addLog(`🃏 Developer proposes: "${proposedOption.title}". All vote!`) };
    }

    case 'SUBMIT_UPDATE_VOTE': {
      const { voterId, vote } = action.payload;
      const pa = { ...state.pendingAction, votes: { ...state.pendingAction.votes, [voterId]: vote } };
      if (Object.keys(pa.votes).length >= state.players.length) {
        let players = clonePlayers(), yesVotes = 0, noVotes = 0;
        Object.entries(pa.votes).forEach(([vId, v]) => {
          const voter = players.find(p => p.id === parseInt(vId));
          const w = ((state.settings.roles[voter.role]) || {}).voteWeight || 1;
          if (v === 'YES') yesVotes += w; else noVotes += w;
        });
        let logs;
        if (yesVotes > noVotes) {
          const eff = pa.proposedOption.effect;
          logs = addLog(`✅ Update Approved: "${pa.proposedOption.title}"`);
          if (eff === 'EIP_001_A') players.forEach(p => { p.balance += 2; p.history = [{ amount: 2, reason: 'EIP001-A' }, ...p.history].slice(0, 10); });
          else if (eff === 'AIRDROP_A') players.forEach(p => { p.balance += 5; p.history = [{ amount: 5, reason: 'Airdrop' }, ...p.history].slice(0, 10); });
          else if (eff === 'AIRDROP_B') {
            const bottom2 = [...players].sort((a, b) => a.balance - b.balance).slice(0, 2).map(p => p.id);
            players.forEach(p => { if (bottom2.includes(p.id)) { p.balance += 10; p.history = [{ amount: 10, reason: 'Targeted Airdrop' }, ...p.history].slice(0, 10); } });
          }
          else if (eff === 'FORK_A') players.forEach(p => { if (p.role === 'miner') { p.balance += 5; p.history = [{ amount: 5, reason: 'Chain A' }, ...p.history].slice(0, 10); } });
          else if (eff === 'FORK_B') players.forEach(p => {
            if (p.role === 'validator') { p.balance += 5; p.history = [{ amount: 5, reason: 'Chain B' }, ...p.history].slice(0, 10); }
            else { p.balance -= 5; p.history = [{ amount: -5, reason: 'Chain B Minority' }, ...p.history].slice(0, 10); }
          });
          else if (eff === 'ORACLE_A') { state.securityLevel = 1; }
          else if (eff === 'ORACLE_B') { state.securityLevel = state.securityLevel + 10; }
        } else {
          logs = addLog(`❌ Update Rejected. Status quo maintained.`);
        }
        if (state.round >= state.settings.maxRounds) {
          const winner = players.reduce((prev, cur) => prev.balance > cur.balance ? prev : cur);
          return { ...state, players, phase: 'GAME_OVER', winner, pendingAction: null,
                   logs: addLog(`🏆 GAME OVER! ${winner.name} wins with ${winner.balance} TK!`) };
        }
        return { ...state, players, phase: 'START_ROUND', pendingAction: null,
                 round: state.round + 1, currentTurnPlayerIndex: 0, logs };
      }
      return { ...state, pendingAction: pa, logs: addLog(`Player ${voterId} voted ${vote} on Update.`) };
    }

    case 'RESET_GAME':
      return forkCreateInitialState(state.settings);

    case 'UPDATE_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.payload } };

    case 'APPLY_SETTINGS_AND_RESTART':
      return forkCreateInitialState(action.payload);

    default:
      return state;
  }
}

// Expose globally
window.ForkGame = {
  gameReducer: forkGameReducer,
  createInitialState: forkCreateInitialState,
  defaultSettings: FORK_DEFAULT_SETTINGS,
  UPDATE_CARDS: FORK_UPDATE_CARDS,
};

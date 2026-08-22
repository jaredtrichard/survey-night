(function () {
  "use strict";

  const Room = globalThis.SurveyNightRoom;
  const roomInput = document.getElementById("roomCode");
  const form = document.getElementById("roomForm");
  const newBtn = document.getElementById("newRoom");
  const links = document.getElementById("joinLinks");
  const codeLabel = document.getElementById("liveCode");

  function currentRoom() {
    const typed = Room.normalizeRoomCode(roomInput.value);
    if (Room.isValidRoomCode(typed)) return typed;
    const fromUrl = Room.parseJoin(window.location.search).room;
    if (fromUrl) return fromUrl;
    return "";
  }

  function setRoom(code) {
    const room = Room.normalizeRoomCode(code);
    roomInput.value = room;
    if (Room.isValidRoomCode(room)) {
      const url = new URL(window.location.href);
      url.searchParams.set("room", room);
      window.history.replaceState({}, "", url.pathname + url.search);
    }
    renderLinks();
  }

  function renderLinks() {
    const room = currentRoom();
    if (!Room.isValidRoomCode(room)) {
      links.classList.add("hidden");
      return;
    }
    links.classList.remove("hidden");
    codeLabel.textContent = room;
    document.getElementById("linkTv").href = Room.joinPath("tv.html", room, { role: "tv" });
    document.getElementById("linkHost").href = Room.joinPath("host.html", room, { role: "host" });
    document.getElementById("linkLeft").href = Room.joinPath("buzzer.html", room, {
      role: "left",
      team: "left",
    });
    document.getElementById("linkRight").href = Room.joinPath("buzzer.html", room, {
      role: "right",
      team: "right",
    });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    const room = Room.normalizeRoomCode(roomInput.value);
    if (!Room.isValidRoomCode(room)) {
      roomInput.focus();
      return;
    }
    setRoom(room);
  });

  newBtn.addEventListener("click", function () {
    setRoom(Room.randomRoomCode());
  });

  const initial = Room.parseJoin(window.location.search).room || Room.randomRoomCode();
  setRoom(initial);
})();

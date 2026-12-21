package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	qrcode "github.com/skip2/go-qrcode"
	"go.mau.fi/whatsmeow"
	waProto "go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
	_ "modernc.org/sqlite"
)

type message struct {
	ID         string    `json:"id"`
	ChatJID    string    `json:"chatJid"`
	Sender     string    `json:"sender"`
	SenderName string    `json:"senderName"`
	Text       string    `json:"text"`
	Timestamp  time.Time `json:"timestamp"`
	FromMe     bool      `json:"fromMe"`
	IsGroup    bool      `json:"isGroup"`
}

func (b *bridge) saveContact(chatJID, displayName string) error {
	_, err := b.history.Exec(`INSERT INTO contacts(chat_jid, display_name) VALUES(?, ?)
		ON CONFLICT(chat_jid) DO UPDATE SET display_name = excluded.display_name`, chatJID, displayName)
	return err
}

type chat struct {
	JID      string    `json:"jid"`
	Name     string    `json:"name"`
	LastText string    `json:"lastText"`
	LastAt   time.Time `json:"lastAt"`
	IsGroup  bool      `json:"isGroup"`
}

func directJID(phoneNumber string) (types.JID, bool) {
	if !strings.HasPrefix(phoneNumber, "+") || !validPhoneNumber(phoneNumber) {
		return types.JID{}, false
	}
	return types.NewJID(strings.TrimPrefix(phoneNumber, "+"), types.DefaultUserServer), true
}

type bridge struct {
	mu        sync.RWMutex
	client    *whatsmeow.Client
	container *sqlstore.Container
	history   *sql.DB
	aead      cipher.AEAD
	token     string
	state     string
	qrPNG     string
	jid       string
	lastErr   string
	dropped   chan struct{}
	ctx       context.Context
	cancel    context.CancelFunc
	closeOnce sync.Once
}

type apiError struct {
	Message string `json:"message"`
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	jwtSecret := os.Getenv("JWT_SECRET")
	if len(jwtSecret) < 32 {
		return errors.New("JWT_SECRET must be set to the application's 32-character minimum")
	}
	dataDir := os.Getenv("WHATSAPP_DATA_DIR")
	if dataDir == "" {
		dataDir = filepath.Join("uploads", "private", "whatsapp")
	}
	if err := os.MkdirAll(dataDir, 0700); err != nil {
		return fmt.Errorf("create WhatsApp data directory: %w", err)
	}
	_ = os.Chmod(dataDir, 0700)

	devicePath := filepath.Join(dataDir, "device.db")
	deviceURL := "file:///" + filepath.ToSlash(devicePath) + "?_foreign_keys=on"
	container, err := sqlstore.New(context.Background(), "sqlite", deviceURL, waLog.Stdout("LaxaLabWhatsApp", "ERROR", false))
	if err != nil {
		return fmt.Errorf("open WhatsApp device store: %w", err)
	}
	device, err := container.GetFirstDevice(context.Background())
	if err != nil {
		_ = container.Close()
		return fmt.Errorf("load WhatsApp device: %w", err)
	}
	client := whatsmeow.NewClient(device, waLog.Stdout("LaxaLabWhatsApp", "ERROR", false))

	history, err := sql.Open("sqlite", filepath.Join(dataDir, "history.db"))
	if err != nil {
		_ = container.Close()
		return fmt.Errorf("open WhatsApp history: %w", err)
	}
	history.SetMaxOpenConns(1)
	history.SetMaxIdleConns(1)
	if _, err = history.Exec(`PRAGMA journal_mode=WAL`); err != nil {
		_ = history.Close()
		_ = container.Close()
		return fmt.Errorf("enable WhatsApp history journaling: %w", err)
	}
	if _, err = history.Exec(`CREATE TABLE IF NOT EXISTS messages (
			id TEXT PRIMARY KEY,
			chat_jid TEXT NOT NULL,
			sender TEXT NOT NULL,
			sender_name TEXT NOT NULL DEFAULT '',
			body_enc TEXT NOT NULL,
			timestamp_ms INTEGER NOT NULL,
			from_me INTEGER NOT NULL,
			is_group INTEGER NOT NULL
		)`); err != nil {
		_ = history.Close()
		_ = container.Close()
		return fmt.Errorf("initialize WhatsApp history: %w", err)
	}
	if _, err = history.Exec(`CREATE INDEX IF NOT EXISTS messages_chat_time ON messages(chat_jid, timestamp_ms)`); err != nil {
		_ = history.Close()
		_ = container.Close()
		return fmt.Errorf("index WhatsApp history: %w", err)
	}
	if _, err = history.Exec(`CREATE TABLE IF NOT EXISTS contacts (
		chat_jid TEXT PRIMARY KEY,
		display_name TEXT NOT NULL DEFAULT ''
	)`); err != nil {
		_ = history.Close()
		_ = container.Close()
		return fmt.Errorf("initialize WhatsApp contacts: %w", err)
	}
	_ = os.Chmod(filepath.Join(dataDir, "history.db"), 0600)

	key := sha256.Sum256([]byte(jwtSecret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return fmt.Errorf("initialize history encryption: %w", err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return fmt.Errorf("initialize history encryption: %w", err)
	}
	token := os.Getenv("WHATSAPP_BRIDGE_TOKEN")
	if token == "" {
		token = jwtSecret
	}
	bridgeContext, cancelBridge := context.WithCancel(context.Background())
	b := &bridge{
		client: client, container: container, history: history, aead: aead,
		token: token, state: "starting", dropped: make(chan struct{}, 1),
		ctx: bridgeContext, cancel: cancelBridge,
	}
	client.AddEventHandler(b.handleEvent)
	go b.connectionLoop()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /internal/status", b.authorize(b.status))
	mux.HandleFunc("POST /internal/connect", b.authorize(b.connect))
	mux.HandleFunc("POST /internal/logout", b.authorize(b.logout))
	mux.HandleFunc("GET /internal/chats", b.authorize(b.chats))
	mux.HandleFunc("GET /internal/chats/{jid}/messages", b.authorize(b.messages))
	mux.HandleFunc("POST /internal/messages", b.authorize(b.sendText))
	mux.HandleFunc("POST /internal/direct-messages", b.authorize(b.sendDirectMessage))
	mux.HandleFunc("POST /internal/media", b.authorize(b.sendMedia))
	mux.HandleFunc("POST /internal/group-participants", b.authorize(b.addGroupParticipants))

	server := &http.Server{
		Addr:              "127.0.0.1:3101",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	listener, err := net.Listen("tcp", server.Addr)
	if err != nil {
		b.close()
		return fmt.Errorf("listen for internal API: %w", err)
	}
	log.Printf("WhatsApp bridge listening on %s", server.Addr)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
		b.close()
	}()
	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		b.close()
		return err
	}
	return nil
}

func (b *bridge) close() {
	b.closeOnce.Do(func() {
		b.cancel()
		b.client.Disconnect()
		b.client.RemoveEventHandler(0)
		_ = b.history.Close()
		_ = b.container.Close()
	})
}

func (b *bridge) authorize(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		provided := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if len(provided) != len(b.token) || subtle.ConstantTimeCompare([]byte(provided), []byte(b.token)) != 1 {
			writeJSON(w, http.StatusUnauthorized, apiError{Message: "Unauthorized"})
			return
		}
		next(w, r)
	}
}

func (b *bridge) status(w http.ResponseWriter, _ *http.Request) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	writeJSON(w, http.StatusOK, map[string]any{
		"state": b.state, "jid": b.jid, "qrPng": b.qrPNG, "error": b.lastErr,
	})
}

func (b *bridge) connect(w http.ResponseWriter, _ *http.Request) {
	b.mu.Lock()
	if !b.client.IsConnected() && b.client.Store.ID == nil {
		b.state = "starting"
		b.lastErr = ""
	}
	b.mu.Unlock()
	select {
	case b.dropped <- struct{}{}:
	default:
	}
	writeJSON(w, http.StatusAccepted, map[string]bool{"ok": true})
}

func (b *bridge) logout(w http.ResponseWriter, _ *http.Request) {
	if b.client.Store.ID != nil {
		logoutContext, cancel := context.WithTimeout(b.ctx, 10*time.Second)
		defer cancel()
		if err := b.client.Logout(logoutContext); err != nil {
			b.setError(err)
			writeJSON(w, http.StatusBadGateway, apiError{Message: "Could not log out from WhatsApp"})
			return
		}
	}
	b.mu.Lock()
	b.state, b.qrPNG, b.jid, b.lastErr = "starting", "", "", ""
	b.mu.Unlock()
	select {
	case b.dropped <- struct{}{}:
	default:
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (b *bridge) chats(w http.ResponseWriter, _ *http.Request) {
	rows, err := b.history.Query(`SELECT latest.chat_jid,
		COALESCE(NULLIF(contacts.display_name, ''), latest.sender_name, latest.chat_jid),
		latest.body_enc, latest.timestamp_ms, latest.is_group
		FROM (
			SELECT chat_jid, sender_name, body_enc, timestamp_ms, is_group,
				ROW_NUMBER() OVER (PARTITION BY chat_jid ORDER BY timestamp_ms DESC, id DESC) AS position
			FROM messages
		) AS latest
		LEFT JOIN contacts ON contacts.chat_jid = latest.chat_jid
		WHERE latest.position = 1
		ORDER BY latest.timestamp_ms DESC LIMIT 200`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not load conversations"})
		return
	}
	defer rows.Close()
	result := make([]chat, 0)
	for rows.Next() {
		var item chat
		var encrypted string
		var timestamp int64
		var group int
		if err := rows.Scan(&item.JID, &item.Name, &encrypted, &timestamp, &group); err != nil {
			writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not load conversations"})
			return
		}
		item.LastText, err = b.decrypt(encrypted)
		if err != nil {
			item.LastText = "[Encrypted message unavailable]"
		}
		item.LastAt, item.IsGroup = time.UnixMilli(timestamp).UTC(), group != 0
		if item.Name == "" {
			item.Name = item.JID
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not load conversations"})
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (b *bridge) messages(w http.ResponseWriter, r *http.Request) {
	jid := r.PathValue("jid")
	if !validJID(jid) {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Invalid chat"})
		return
	}
	limit := 50
	if parsed, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && parsed > 0 && parsed <= 100 {
		limit = parsed
	}
	rows, err := b.history.Query(`SELECT id, chat_jid, sender, sender_name, body_enc, timestamp_ms, from_me, is_group
		FROM messages WHERE chat_jid = ? ORDER BY timestamp_ms DESC LIMIT ?`, jid, limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not load messages"})
		return
	}
	defer rows.Close()
	result := make([]message, 0)
	for rows.Next() {
		var item message
		var encrypted string
		var timestamp int64
		var fromMe, group int
		if err := rows.Scan(&item.ID, &item.ChatJID, &item.Sender, &item.SenderName, &encrypted, &timestamp, &fromMe, &group); err != nil {
			writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not load messages"})
			return
		}
		item.Text, err = b.decrypt(encrypted)
		if err != nil {
			item.Text = "[Encrypted message unavailable]"
		}
		item.Timestamp, item.FromMe, item.IsGroup = time.UnixMilli(timestamp).UTC(), fromMe != 0, group != 0
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not load messages"})
		return
	}
	for left, right := 0, len(result)-1; left < right; left, right = left+1, right-1 {
		result[left], result[right] = result[right], result[left]
	}
	writeJSON(w, http.StatusOK, result)
}

func (b *bridge) sendText(w http.ResponseWriter, r *http.Request) {
	var input struct {
		ChatJID string `json:"chatJid"`
		Text    string `json:"text"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil || !validJID(input.ChatJID) || strings.TrimSpace(input.Text) == "" || utf8.RuneCountInString(input.Text) > 4096 {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "A valid chat and message of 1–4096 characters are required"})
		return
	}
	var knownChat string
	if err := b.history.QueryRow(`SELECT chat_jid FROM messages WHERE chat_jid = ? LIMIT 1`, input.ChatJID).Scan(&knownChat); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, apiError{Message: "Conversation not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not verify the conversation"})
		return
	}
	if !b.client.IsConnected() {
		writeJSON(w, http.StatusServiceUnavailable, apiError{Message: "WhatsApp is not connected"})
		return
	}
	to, err := types.ParseJID(input.ChatJID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Invalid chat"})
		return
	}
	sendContext, cancel := context.WithTimeout(b.ctx, 20*time.Second)
	defer cancel()
	response, err := b.client.SendMessage(sendContext, to, &waProto.Message{Conversation: proto.String(input.Text)})
	if err != nil {
		b.setError(err)
		writeJSON(w, http.StatusBadGateway, apiError{Message: "WhatsApp could not send the message"})
		return
	}
	msg := message{
		ID: response.ID, ChatJID: input.ChatJID, Sender: "me", SenderName: "LaxaLab",
		Text: input.Text, Timestamp: time.Now().UTC(), FromMe: true, IsGroup: strings.HasSuffix(input.ChatJID, "@g.us"),
	}
	if err := b.storeMessage(msg); err != nil {
		log.Printf("persist outgoing WhatsApp message: %v", err)
	}
	writeJSON(w, http.StatusAccepted, msg)
}

func (b *bridge) sendDirectMessage(w http.ResponseWriter, r *http.Request) {
	var input struct {
		PhoneNumber      string `json:"phoneNumber"`
		DisplayName      string `json:"displayName"`
		Text             string `json:"text"`
		ConsentConfirmed bool   `json:"consentConfirmed"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil ||
		!validPhoneNumber(input.PhoneNumber) || !strings.HasPrefix(input.PhoneNumber, "+") ||
		strings.TrimSpace(input.Text) == "" || utf8.RuneCountInString(input.Text) > 4096 ||
		utf8.RuneCountInString(input.DisplayName) > 80 || !input.ConsentConfirmed {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "A valid international phone number, opted-in recipient, and message are required"})
		return
	}
	if !b.client.IsConnected() {
		writeJSON(w, http.StatusServiceUnavailable, apiError{Message: "WhatsApp is not connected"})
		return
	}

	lookupContext, cancelLookup := context.WithTimeout(b.ctx, 15*time.Second)
	recipients, err := b.client.IsOnWhatsApp(lookupContext, []string{input.PhoneNumber})
	cancelLookup()
	if err != nil {
		writeJSON(w, http.StatusBadGateway, apiError{Message: "Could not verify the WhatsApp recipient"})
		return
	}
	if len(recipients) != 1 || !recipients[0].IsIn {
		writeJSON(w, http.StatusUnprocessableEntity, apiError{Message: "This phone number is not registered on WhatsApp"})
		return
	}

	to, ok := directJID(input.PhoneNumber)
	if !ok {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Invalid international phone number"})
		return
	}
	if resolved := recipients[0].JID; validJID(resolved.String()) && resolved.Server != types.GroupServer {
		to = resolved
	}
	sendContext, cancelSend := context.WithTimeout(b.ctx, 20*time.Second)
	defer cancelSend()
	response, err := b.client.SendMessage(sendContext, to, &waProto.Message{Conversation: proto.String(strings.TrimSpace(input.Text))})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, apiError{Message: "WhatsApp could not send the message"})
		return
	}

	chatJID := response.Chat.String()
	if !validJID(chatJID) {
		chatJID = to.String()
	}
	displayName := strings.TrimSpace(input.DisplayName)
	if displayName == "" {
		displayName = strings.TrimPrefix(input.PhoneNumber, "+")
	}
	if err := b.saveContact(chatJID, displayName); err != nil {
		log.Printf("persist WhatsApp contact name: %v", err)
	}
	msg := message{
		ID: response.ID, ChatJID: chatJID, Sender: "me", SenderName: "LaxaLab",
		Text: strings.TrimSpace(input.Text), Timestamp: time.Now().UTC(), FromMe: true,
	}
	if err := b.storeMessage(msg); err != nil {
		log.Printf("persist outgoing WhatsApp message: %v", err)
	}
	writeJSON(w, http.StatusAccepted, msg)
}

func (b *bridge) sendMedia(w http.ResponseWriter, r *http.Request) {
	var input struct {
		ChatJID    string `json:"chatJid"`
		FileBase64 string `json:"fileBase64"`
		FileName   string `json:"fileName"`
		MIMEType   string `json:"mimeType"`
		Caption    string `json:"caption"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8*1024*1024)
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil ||
		!validJID(input.ChatJID) || len(input.FileName) == 0 || len(input.FileName) > 180 ||
		utf8.RuneCountInString(input.Caption) > 1024 {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Invalid chat or attachment details"})
		return
	}
	var knownChat string
	if err := b.history.QueryRow(`SELECT chat_jid FROM messages WHERE chat_jid = ? LIMIT 1`, input.ChatJID).Scan(&knownChat); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, apiError{Message: "Conversation not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not verify the conversation"})
		return
	}
	file, err := base64.StdEncoding.DecodeString(input.FileBase64)
	if err != nil || len(file) == 0 || len(file) > 5*1024*1024 {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Attachment must be between 1 byte and 5 MB"})
		return
	}
	mediaType, allowed := mediaTypeForMIME(input.MIMEType)
	if !allowed {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Unsupported attachment type"})
		return
	}
	if !b.client.IsConnected() {
		writeJSON(w, http.StatusServiceUnavailable, apiError{Message: "WhatsApp is not connected"})
		return
	}
	to, err := types.ParseJID(input.ChatJID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Invalid chat"})
		return
	}
	sendContext, cancel := context.WithTimeout(b.ctx, 30*time.Second)
	defer cancel()
	uploaded, err := b.client.Upload(sendContext, file, mediaType)
	if err != nil {
		b.setError(err)
		writeJSON(w, http.StatusBadGateway, apiError{Message: "WhatsApp could not upload the attachment"})
		return
	}
	name := filepath.Base(strings.ReplaceAll(input.FileName, "\\", "/"))
	if name == "." || name == "/" {
		name = "attachment"
	}
	fileLength := proto.Uint64(uint64(len(file)))
	var content *waProto.Message
	switch mediaType {
	case whatsmeow.MediaImage:
		content = &waProto.Message{ImageMessage: &waProto.ImageMessage{
			URL: proto.String(uploaded.URL), Mimetype: proto.String(input.MIMEType),
			Caption: proto.String(input.Caption), FileSHA256: uploaded.FileSHA256,
			FileLength: fileLength, MediaKey: uploaded.MediaKey,
			FileEncSHA256: uploaded.FileEncSHA256, DirectPath: proto.String(uploaded.DirectPath),
		}}
	case whatsmeow.MediaVideo:
		content = &waProto.Message{VideoMessage: &waProto.VideoMessage{
			URL: proto.String(uploaded.URL), Mimetype: proto.String(input.MIMEType),
			Caption: proto.String(input.Caption), FileSHA256: uploaded.FileSHA256,
			FileLength: fileLength, MediaKey: uploaded.MediaKey,
			FileEncSHA256: uploaded.FileEncSHA256, DirectPath: proto.String(uploaded.DirectPath),
		}}
	case whatsmeow.MediaDocument:
		content = &waProto.Message{DocumentMessage: &waProto.DocumentMessage{
			URL: proto.String(uploaded.URL), Mimetype: proto.String(input.MIMEType),
			FileName: proto.String(name), Caption: proto.String(input.Caption),
			FileSHA256: uploaded.FileSHA256, FileLength: fileLength, MediaKey: uploaded.MediaKey,
			FileEncSHA256: uploaded.FileEncSHA256, DirectPath: proto.String(uploaded.DirectPath),
		}}
	case whatsmeow.MediaAudio:
		content = &waProto.Message{AudioMessage: &waProto.AudioMessage{
			URL: proto.String(uploaded.URL), Mimetype: proto.String(input.MIMEType),
			FileSHA256: uploaded.FileSHA256, FileLength: fileLength, MediaKey: uploaded.MediaKey,
			FileEncSHA256: uploaded.FileEncSHA256, DirectPath: proto.String(uploaded.DirectPath),
		}}
	}
	response, err := b.client.SendMessage(sendContext, to, content)
	if err != nil {
		b.setError(err)
		writeJSON(w, http.StatusBadGateway, apiError{Message: "WhatsApp could not send the attachment"})
		return
	}
	preview := strings.TrimSpace(input.Caption)
	if preview == "" {
		preview = "[" + mediaLabelForType(mediaType) + ": " + name + "]"
	}
	msg := message{
		ID: response.ID, ChatJID: input.ChatJID, Sender: "me", SenderName: "LaxaLab",
		Text: preview, Timestamp: time.Now().UTC(), FromMe: true, IsGroup: strings.HasSuffix(input.ChatJID, "@g.us"),
	}
	if err := b.storeMessage(msg); err != nil {
		log.Printf("persist outgoing WhatsApp media message: %v", err)
	}
	writeJSON(w, http.StatusAccepted, msg)
}

func mediaTypeForMIME(value string) (whatsmeow.MediaType, bool) {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "image/jpeg", "image/png":
		return whatsmeow.MediaImage, true
	case "video/mp4":
		return whatsmeow.MediaVideo, true
	case "audio/mpeg", "audio/mp4", "audio/ogg":
		return whatsmeow.MediaAudio, true
	case "application/pdf", "text/plain":
		return whatsmeow.MediaDocument, true
	default:
		return "", false
	}
}

func mediaLabelForType(mediaType whatsmeow.MediaType) string {
	switch mediaType {
	case whatsmeow.MediaImage:
		return "image"
	case whatsmeow.MediaVideo:
		return "video"
	case whatsmeow.MediaAudio:
		return "audio"
	default:
		return "document"
	}
}

func (b *bridge) addGroupParticipants(w http.ResponseWriter, r *http.Request) {
	var input struct {
		GroupJID     string   `json:"groupJid"`
		PhoneNumbers []string `json:"phoneNumbers"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil ||
		!validJID(input.GroupJID) || !strings.HasSuffix(input.GroupJID, "@g.us") ||
		len(input.PhoneNumbers) == 0 || len(input.PhoneNumbers) > 10 {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "A valid group and 1–10 phone numbers are required"})
		return
	}

	var isGroup int
	if err := b.history.QueryRow(`SELECT is_group FROM messages WHERE chat_jid = ? LIMIT 1`, input.GroupJID).Scan(&isGroup); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, apiError{Message: "Group conversation not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, apiError{Message: "Could not verify the group"})
		return
	}
	if isGroup == 0 {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "The selected conversation is not a group"})
		return
	}
	if !b.client.IsConnected() {
		writeJSON(w, http.StatusServiceUnavailable, apiError{Message: "WhatsApp is not connected"})
		return
	}

	seen := make(map[string]struct{}, len(input.PhoneNumbers))
	participants := make([]types.JID, 0, len(input.PhoneNumbers))
	normalizedNumbers := make([]string, 0, len(input.PhoneNumbers))
	for _, phone := range input.PhoneNumbers {
		number := strings.TrimPrefix(phone, "+")
		if !validPhoneNumber(phone) {
			writeJSON(w, http.StatusBadRequest, apiError{Message: "Phone numbers must use international format, such as +9665XXXXXXXX"})
			return
		}
		if _, exists := seen[number]; exists {
			writeJSON(w, http.StatusBadRequest, apiError{Message: "Duplicate phone numbers are not allowed"})
			return
		}
		seen[number] = struct{}{}
		normalizedNumbers = append(normalizedNumbers, number)
		participants = append(participants, types.NewJID(number, types.DefaultUserServer))
	}

	groupJID, err := types.ParseJID(input.GroupJID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiError{Message: "Invalid group"})
		return
	}
	ctx, cancel := context.WithTimeout(b.ctx, 20*time.Second)
	defer cancel()
	results, err := b.client.UpdateGroupParticipants(ctx, groupJID, participants, whatsmeow.ParticipantChangeAdd)
	if err != nil {
		b.setError(err)
		writeJSON(w, http.StatusBadGateway, apiError{Message: "WhatsApp could not update group participants"})
		return
	}

	type participantResult struct {
		PhoneNumber string `json:"phoneNumber"`
		Status      string `json:"status"`
	}
	resultByNumber := make(map[string]string, len(results))
	for _, participant := range results {
		number := participant.PhoneNumber.User
		if number == "" {
			number = participant.JID.User
		}
		if participant.Error != 0 {
			resultByNumber[number] = "failed"
		} else if participant.AddRequest != nil {
			resultByNumber[number] = "invite_pending"
		} else {
			resultByNumber[number] = "added"
		}
	}
	response := make([]participantResult, 0, len(normalizedNumbers))
	for _, number := range normalizedNumbers {
		status, exists := resultByNumber[number]
		if !exists {
			status = "unknown"
		}
		response = append(response, participantResult{PhoneNumber: number, Status: status})
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": response})
}

func validPhoneNumber(value string) bool {
	number := strings.TrimPrefix(value, "+")
	if len(number) < 8 || len(number) > 15 || number[0] < '1' || number[0] > '9' {
		return false
	}
	for _, digit := range number {
		if digit < '0' || digit > '9' {
			return false
		}
	}
	return true
}

func (b *bridge) connectionLoop() {
	backoff := time.Second
	for {
		if b.ctx.Err() != nil {
			return
		}
		if b.client.Store.ID == nil {
			if err := b.pair(); err != nil {
				b.setError(err)
				if !b.wait(backoff) {
					return
				}
				if backoff < 30*time.Second {
					backoff *= 2
				}
			} else {
				backoff = time.Second
			}
			continue
		}
		if !b.client.IsConnected() {
			if err := b.client.Connect(); err != nil {
				b.setError(err)
				if !b.wait(backoff) {
					return
				}
				if backoff < 30*time.Second {
					backoff *= 2
				}
				continue
			}
		}
		backoff = time.Second
		select {
		case <-b.dropped:
		case <-b.ctx.Done():
			return
		}
	}
}

func (b *bridge) pair() error {
	ctx, cancel := context.WithTimeout(b.ctx, 5*time.Minute)
	defer cancel()
	channel, err := b.client.GetQRChannel(ctx)
	if err != nil {
		return fmt.Errorf("open QR pairing: %w", err)
	}
	b.mu.Lock()
	b.state, b.qrPNG, b.lastErr = "awaiting_qr", "", ""
	b.mu.Unlock()
	if err := b.client.Connect(); err != nil {
		return fmt.Errorf("connect for QR pairing: %w", err)
	}
	for item := range channel {
		switch {
		case item.Event == whatsmeow.QRChannelEventCode:
			png, err := qrcode.Encode(item.Code, qrcode.Medium, 320)
			if err != nil {
				return fmt.Errorf("render WhatsApp QR: %w", err)
			}
			b.mu.Lock()
			b.qrPNG, b.state = base64.StdEncoding.EncodeToString(png), "awaiting_qr"
			b.mu.Unlock()
		case item == whatsmeow.QRChannelSuccess:
			b.mu.Lock()
			b.qrPNG, b.state = "", "connecting"
			b.mu.Unlock()
			return nil
		case item.Event == whatsmeow.QRChannelEventError:
			if item.Error != nil {
				return fmt.Errorf("WhatsApp QR pairing: %w", item.Error)
			}
			return errors.New("WhatsApp QR pairing failed")
		}
	}
	if b.client.Store.ID != nil {
		return nil
	}
	return errors.New("WhatsApp QR pairing expired")
}

func (b *bridge) handleEvent(raw any) {
	switch event := raw.(type) {
	case *events.Connected:
		jid := ""
		if b.client.Store.ID != nil {
			jid = b.client.Store.ID.ToNonAD().String()
		}
		b.mu.Lock()
		b.state, b.jid, b.qrPNG, b.lastErr = "connected", jid, "", ""
		b.mu.Unlock()
	case *events.Disconnected:
		b.mu.Lock()
		if b.client.Store.ID == nil {
			b.state = "awaiting_qr"
		} else {
			b.state = "disconnected"
		}
		b.mu.Unlock()
		select {
		case b.dropped <- struct{}{}:
		default:
		}
	case *events.LoggedOut:
		b.mu.Lock()
		b.state, b.jid, b.qrPNG = "logged_out", "", ""
		b.mu.Unlock()
		select {
		case b.dropped <- struct{}{}:
		default:
		}
	case *events.Message:
		b.saveIncoming(event)
	}
}

func (b *bridge) saveIncoming(event *events.Message) {
	if event.Info.IsFromMe || event.Info.IsIncomingBroadcast() || event.Message == nil {
		return
	}
	event.UnwrapRaw()
	text := messageText(event.Message)
	if text == "" {
		return
	}
	msg := message{
		ID: event.Info.ID, ChatJID: event.Info.Chat.ToNonAD().String(),
		Sender: event.Info.Sender.ToNonAD().String(), SenderName: event.Info.PushName,
		Text: text, Timestamp: event.Info.Timestamp.UTC(), IsGroup: event.Info.IsGroup,
	}
	if msg.Timestamp.IsZero() {
		msg.Timestamp = time.Now().UTC()
	}
	if err := b.storeMessage(msg); err != nil {
		log.Printf("persist incoming WhatsApp message: %v", err)
	}
}

func messageText(msg *waProto.Message) string {
	switch {
	case msg.GetConversation() != "":
		return msg.GetConversation()
	case msg.GetExtendedTextMessage() != nil:
		return msg.GetExtendedTextMessage().GetText()
	case msg.GetImageMessage() != nil:
		if caption := msg.GetImageMessage().GetCaption(); caption != "" {
			return caption
		}
		return "[Image]"
	case msg.GetVideoMessage() != nil:
		if caption := msg.GetVideoMessage().GetCaption(); caption != "" {
			return caption
		}
		return "[Video]"
	case msg.GetDocumentMessage() != nil:
		if caption := msg.GetDocumentMessage().GetCaption(); caption != "" {
			return caption
		}
		return "[Document: " + msg.GetDocumentMessage().GetFileName() + "]"
	case msg.GetAudioMessage() != nil:
		return "[Audio]"
	case msg.GetStickerMessage() != nil:
		return "[Sticker]"
	default:
		return ""
	}
}

func (b *bridge) storeMessage(msg message) error {
	encrypted, err := b.encrypt(msg.Text)
	if err != nil {
		return err
	}
	fromMe, group := 0, 0
	if msg.FromMe {
		fromMe = 1
	}
	if msg.IsGroup {
		group = 1
	}
	_, err = b.history.Exec(`INSERT INTO messages(id, chat_jid, sender, sender_name, body_enc, timestamp_ms, from_me, is_group)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
		msg.ID, msg.ChatJID, msg.Sender, msg.SenderName, encrypted, msg.Timestamp.UnixMilli(), fromMe, group)
	if err != nil {
		return err
	}
	_, err = b.history.Exec(`DELETE FROM messages WHERE timestamp_ms < ?`, time.Now().AddDate(0, -6, 0).UnixMilli())
	return err
}

func (b *bridge) encrypt(value string) (string, error) {
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	encrypted := b.aead.Seal(nonce, nonce, []byte(value), nil)
	return base64.RawStdEncoding.EncodeToString(encrypted), nil
}

func (b *bridge) decrypt(value string) (string, error) {
	combined, err := base64.RawStdEncoding.DecodeString(value)
	if err != nil || len(combined) < b.aead.NonceSize() {
		return "", errors.New("invalid encrypted message")
	}
	nonce, ciphertext := combined[:b.aead.NonceSize()], combined[b.aead.NonceSize():]
	plaintext, err := b.aead.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", err
	}
	return string(plaintext), nil
}

func (b *bridge) setError(err error) {
	b.mu.Lock()
	b.state, b.lastErr = "error", err.Error()
	if b.client.Store.ID != nil {
		b.jid = b.client.Store.ID.ToNonAD().String()
	}
	b.mu.Unlock()
	log.Printf("WhatsApp bridge: %v", err)
}

func (b *bridge) wait(duration time.Duration) bool {
	timer := time.NewTimer(duration)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-b.ctx.Done():
		return false
	}
}

func validJID(jid string) bool {
	if len(jid) > 128 || strings.ContainsAny(jid, "\r\n/\\") {
		return false
	}
	if !strings.HasSuffix(jid, "@s.whatsapp.net") && !strings.HasSuffix(jid, "@g.us") && !strings.HasSuffix(jid, "@lid") {
		return false
	}
	_, err := types.ParseJID(jid)
	return err == nil
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

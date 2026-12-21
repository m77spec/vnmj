package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/base64"
	"testing"

	"go.mau.fi/whatsmeow"
)

func TestValidJID(t *testing.T) {
	for _, jid := range []string{
		"15551234567@s.whatsapp.net",
		"120363000000000000@g.us",
		"1234567890@lid",
	} {
		if !validJID(jid) {
			t.Errorf("expected valid JID %q", jid)
		}
	}
	for _, jid := range []string{
		"",
		"javascript:alert(1)",
		"15551234567@s.whatsapp.net/path",
		"15551234567@broadcast",
	} {
		if validJID(jid) {
			t.Errorf("expected invalid JID %q", jid)
		}
	}
}

func TestValidPhoneNumber(t *testing.T) {
	for _, phone := range []string{
		"+966512345678",
		"14155552671",
	} {
		if !validPhoneNumber(phone) {
			t.Errorf("expected valid international phone number %q", phone)
		}
	}
	for _, phone := range []string{
		"",
		"+0123456789",
		"+1234567",
		"+1234567890123456",
		"+1 4155552671",
		"++14155552671",
	} {
		if validPhoneNumber(phone) {
			t.Errorf("expected invalid international phone number %q", phone)
		}
	}
}

func TestDirectJIDRequiresInternationalPhoneNumber(t *testing.T) {
	jid, ok := directJID("+966512345678")
	if !ok {
		t.Fatal("directJID rejected a valid international phone number")
	}
	if got, want := jid.String(), "966512345678@s.whatsapp.net"; got != want {
		t.Fatalf("directJID() = %q, want %q", got, want)
	}

	for _, phone := range []string{"966512345678", "+0123456789", "+1234567"} {
		if _, ok := directJID(phone); ok {
			t.Errorf("directJID accepted invalid international phone number %q", phone)
		}
	}
}

func TestMediaTypeForMIME(t *testing.T) {
	tests := []struct {
		mimeType string
		want     whatsmeow.MediaType
		allowed  bool
	}{
		{mimeType: "image/jpeg", want: whatsmeow.MediaImage, allowed: true},
		{mimeType: "image/png", want: whatsmeow.MediaImage, allowed: true},
		{mimeType: "video/mp4", want: whatsmeow.MediaVideo, allowed: true},
		{mimeType: "audio/mpeg", want: whatsmeow.MediaAudio, allowed: true},
		{mimeType: "audio/mp4", want: whatsmeow.MediaAudio, allowed: true},
		{mimeType: "audio/ogg", want: whatsmeow.MediaAudio, allowed: true},
		{mimeType: "application/pdf", want: whatsmeow.MediaDocument, allowed: true},
		{mimeType: "text/plain", want: whatsmeow.MediaDocument, allowed: true},
		{mimeType: " image/PNG ", want: whatsmeow.MediaImage, allowed: true},
		{mimeType: "image/svg+xml", allowed: false},
		{mimeType: "application/octet-stream", allowed: false},
	}

	for _, test := range tests {
		got, allowed := mediaTypeForMIME(test.mimeType)
		if allowed != test.allowed {
			t.Errorf("mediaTypeForMIME(%q) allowed = %t, want %t", test.mimeType, allowed, test.allowed)
		}
		if allowed && got != test.want {
			t.Errorf("mediaTypeForMIME(%q) = %v, want %v", test.mimeType, got, test.want)
		}
	}
}

func TestMediaLabelForType(t *testing.T) {
	tests := []struct {
		mediaType whatsmeow.MediaType
		want      string
	}{
		{mediaType: whatsmeow.MediaImage, want: "image"},
		{mediaType: whatsmeow.MediaVideo, want: "video"},
		{mediaType: whatsmeow.MediaAudio, want: "audio"},
		{mediaType: whatsmeow.MediaDocument, want: "document"},
	}

	for _, test := range tests {
		if got := mediaLabelForType(test.mediaType); got != test.want {
			t.Errorf("mediaLabelForType(%v) = %q, want %q", test.mediaType, got, test.want)
		}
	}
}

func TestMessageEncryptionRoundTrip(t *testing.T) {
	key := sha256.Sum256([]byte("test-secret"))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		t.Fatal(err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	service := &bridge{aead: aead}

	const plaintext = "رسالة واتساب سرية"
	encrypted, err := service.encrypt(plaintext)
	if err != nil {
		t.Fatal(err)
	}
	decrypted, err := service.decrypt(encrypted)
	if err != nil {
		t.Fatal(err)
	}
	if decrypted != plaintext {
		t.Fatalf("decrypt() = %q, want %q", decrypted, plaintext)
	}
	second, err := service.encrypt(plaintext)
	if err != nil {
		t.Fatal(err)
	}
	if second == encrypted {
		t.Fatal("encrypt() reused the same nonce and ciphertext")
	}
}

func TestDecryptRejectsTamperedMessage(t *testing.T) {
	key := sha256.Sum256([]byte("test-secret"))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		t.Fatal(err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	service := &bridge{aead: aead}
	encrypted, err := service.encrypt("private")
	if err != nil {
		t.Fatal(err)
	}
	ciphertext, err := base64.RawStdEncoding.DecodeString(encrypted)
	if err != nil {
		t.Fatal(err)
	}
	ciphertext[len(ciphertext)-1] ^= 0x01
	encrypted = base64.RawStdEncoding.EncodeToString(ciphertext)
	if _, err := service.decrypt(encrypted); err == nil {
		t.Fatal("decrypt() accepted modified ciphertext")
	}
}

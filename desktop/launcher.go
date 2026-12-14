package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func showError(message string) {
	title, _ := syscall.UTF16PtrFromString("Browser Engine")
	body, _ := syscall.UTF16PtrFromString(message)
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(
		0, uintptr(unsafe.Pointer(body)), uintptr(unsafe.Pointer(title)), 0x10,
	)
}

func main() {
	self, err := os.Executable()
	if err != nil {
		showError(err.Error())
		os.Exit(1)
	}
	runtime := filepath.Join(filepath.Dir(self), "runtime")
	cmd := exec.Command(filepath.Join(runtime, "BrowserEngineDemo.exe"), os.Args[1:]...)
	cmd.Dir = runtime
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err = cmd.Start(); err != nil {
		showError(fmt.Sprintf("ゲームを起動できません。ZIPをすべて展開してください。\r\n%v", err))
		os.Exit(1)
	}
	if err = cmd.Wait(); err != nil {
		os.Exit(1)
	}
}

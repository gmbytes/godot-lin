// Both x86-64 and AArch64 use 64-bit pointers in the ELF lifecycle tables.
// Local visibility lets the loader relocate the entries without symbol lookups.
.hidden __lin_host_init
.hidden __lin_so_fini
.section .init_array,"aw",%init_array
.balign 8
.quad __lin_host_init
.section .fini_array,"aw",%fini_array
.balign 8
.quad __lin_so_fini
.section .note.GNU-stack,"",%progbits

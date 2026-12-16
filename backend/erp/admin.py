from django.contrib import admin

from .models import (
    Account,
    BankTransaction,
    BudgetCategory,
    BudgetImportBatch,
    BudgetImportRow,
    BudgetItem,
    BudgetLine,
    BudgetReservation,
    BudgetVersion,
    Donation,
    DonationAllocation,
    ExpenseRequest,
    ExpenseRequestLine,
    FiscalYear,
    Fund,
    JournalEntry,
    JournalLine,
    Payment,
    PaymentAllocation,
    RecurringExpense,
    RecurringOccurrence,
)

admin.site.register(FiscalYear)
admin.site.register(Fund)
admin.site.register(BudgetCategory)
admin.site.register(BudgetItem)
admin.site.register(BudgetVersion)
admin.site.register(BudgetLine)
admin.site.register(BudgetImportBatch)
admin.site.register(BudgetImportRow)
admin.site.register(ExpenseRequest)
admin.site.register(ExpenseRequestLine)
admin.site.register(BudgetReservation)
admin.site.register(Payment)
admin.site.register(PaymentAllocation)
admin.site.register(RecurringExpense)
admin.site.register(RecurringOccurrence)
admin.site.register(Donation)
admin.site.register(DonationAllocation)
admin.site.register(Account)
admin.site.register(JournalEntry)
admin.site.register(JournalLine)
admin.site.register(BankTransaction)
